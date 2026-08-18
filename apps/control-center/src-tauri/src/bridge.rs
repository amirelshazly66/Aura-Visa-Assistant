use std::collections::HashMap;
use std::sync::Arc;

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Map, Value};
use tokio::net::TcpListener;
use tokio::sync::{mpsc, Mutex, RwLock};
use tokio_tungstenite::accept_hdr_async;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};

use crate::logs::LogHub;

pub const BRIDGE_PORT: u16 = 8765;
const MAX_MESSAGE_BYTES: usize = 256 * 1024;

const COMMAND_KINDS: &[&str] = &[
    "ping",
    "get_state",
    "refresh_state",
    "preflight",
    "prepare",
    "check_once",
    "stop",
    "focus_page",
    "set_label",
];

const EVENT_KINDS: &[&str] = &[
    "state_changed",
    "availability_result",
    "human_required",
    "warning",
    "log",
    "health",
    "response",
];

/// Shared bridge context (mirrors packages/protocol BridgeServer).
pub struct BridgeCtx {
    pub clients: RwLock<HashMap<String, mpsc::UnboundedSender<String>>>,
    pub pairing_codes: Mutex<HashMap<String, (String, i64)>>,
    pub external_codes: Mutex<Vec<(String, i64)>>,
    /// Secrets per installation (installationId -> secret)
    pub secret: Mutex<HashMap<String, String>>,
    pub insecure_dev_auto_pair: bool,
    pub allow_any_extension: bool,
    pub allowed_extension_ids: Vec<String>,
    /// Called for every validated extension event: (installationId, envelope)
    pub on_event: Mutex<Option<Arc<dyn Fn(&str, Value) + Send + Sync>>>,
    /// Called when a paired extension disconnects: (installationId)
    pub on_disconnect: Mutex<Option<Arc<dyn Fn(&str) + Send + Sync>>>,
    /// Pending command requestId -> response channel (extension replies with a
    /// `response` envelope carrying the same requestId).
    pub pending: Mutex<HashMap<String, tokio::sync::oneshot::Sender<Value>>>,
    pub logs: Arc<LogHub>,
}

fn log(ctx: &Arc<BridgeCtx>, level: &str, message: &str) {
    ctx.logs.push(level, message);
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn hmac_hex(secret: &str, nonce: &str) -> String {
    use hmac::{Hmac, Mac};
    use sha2::Sha256;
    type HmacSha256 = Hmac<Sha256>;
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("hmac accepts any key length");
    mac.update(nonce.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

pub(crate) fn random_hex(bytes: usize) -> String {
    use rand::RngCore;
    let mut buf = vec![0u8; bytes];
    rand::thread_rng().fill_bytes(&mut buf);
    hex::encode(buf)
}

fn random_pairing_code() -> String {
    use rand::Rng;
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = rand::thread_rng();
    (0..6)
        .map(|_| ALPHABET[rng.gen_range(0..ALPHABET.len())] as char)
        .collect()
}

fn timing_safe_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.bytes()
        .zip(b.bytes())
        .fold(0u8, |acc, (x, y)| acc | (x ^ y))
        == 0
}

/// Start the WS bridge server on 127.0.0.1.
pub async fn start_bridge(
    insecure_dev_auto_pair: bool,
    allow_any_extension: bool,
    allowed_extension_ids: Vec<String>,
    logs: Arc<LogHub>,
) -> Result<BridgeHandle, String> {
    let listener = TcpListener::bind(("127.0.0.1", BRIDGE_PORT))
        .await
        .map_err(|e| format!("cannot bind bridge port {}: {e}", BRIDGE_PORT))?;
    let port = listener
        .local_addr()
        .map_err(|e| e.to_string())?
        .port();
    let ctx = Arc::new(BridgeCtx {
        clients: RwLock::new(HashMap::new()),
        pairing_codes: Mutex::new(HashMap::new()),
        external_codes: Mutex::new(Vec::new()),
        secret: Mutex::new(HashMap::new()),
        insecure_dev_auto_pair,
        allow_any_extension,
        allowed_extension_ids,
        on_event: Mutex::new(None),
        on_disconnect: Mutex::new(None),
        pending: Mutex::new(HashMap::new()),
        logs: logs.clone(),
    });

    log(&ctx, "info", &format!("bridge listening on ws://127.0.0.1:{port}"));

    let ctx_for_loop = ctx.clone();
    tokio::spawn(async move {
        loop {
            let (stream, _) = match listener.accept().await {
                Ok(v) => v,
                Err(e) => {
                    log(&ctx_for_loop, "error", &format!("accept failed: {e}"));
                    continue;
                }
            };
            let ctx = ctx_for_loop.clone();
            let ctx_for_conn = ctx.clone();
            tokio::spawn(async move {
                if let Err(e) = handle_connection(stream, ctx).await {
                    log(&ctx_for_conn, "warning", &format!("connection ended: {e}"));
                }
            });
        }
    });

    Ok(BridgeHandle { port, ctx })
}

pub struct BridgeHandle {
    pub port: u16,
    pub ctx: Arc<BridgeCtx>,
}

async fn handle_connection(
    stream: tokio::net::TcpStream,
    ctx: Arc<BridgeCtx>,
) -> Result<(), String> {
    let mut origin = String::new();
    let ws = accept_hdr_async(stream, |req: &Request, resp: Response| {
        origin = req
            .headers()
            .get("origin")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        Ok(resp)
    })
    .await
    .map_err(|e| format!("ws handshake: {e}"))?;

    if !origin_allowed(&ctx, &origin) {
        log(&ctx, "warning", &format!("rejected connection from origin {origin:?}"));
        return Err("origin not allowed".into());
    }

    let (mut writer, mut reader) = ws.split();

    // All outgoing traffic goes through this channel; the writer task owns the sink.
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let mut installation_id: Option<String> = None;
    let mut paired = false;
    let mut nonce = String::new();

    let writer_task = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if writer
                .send(tokio_tungstenite::tungstenite::Message::Text(msg))
                .await
                .is_err()
            {
                break;
            }
        }
    });

    let send_text = |tx: &mpsc::UnboundedSender<String>, text: String| {
        let _ = tx.send(text);
    };

    send_text(
        &tx,
        json!({ "t": "hello_request" }).to_string(),
    );

    while let Some(msg) = reader.next().await {
        let msg = msg.map_err(|e| e.to_string())?;
        let text = match msg {
            tokio_tungstenite::tungstenite::Message::Text(t) => t.to_string(),
            tokio_tungstenite::tungstenite::Message::Ping(_) | tokio_tungstenite::tungstenite::Message::Pong(_) => {
                continue;
            }
            tokio_tungstenite::tungstenite::Message::Close(_) => break,
            _ => continue,
        };
        if text.len() > MAX_MESSAGE_BYTES {
            break;
        }
        let parsed: Value = match serde_json::from_str(&text) {
            Ok(v) => v,
            Err(_) => continue,
        };

        if let Some(t) = parsed.get("t").and_then(|v| v.as_str()) {
            match t {
                "hello" => {
                    let iid = parsed.get("installationId").and_then(|v| v.as_str());
                    let Some(iid) = iid else { break };
                    if iid.len() < 8 {
                        break;
                    }
                    installation_id = Some(iid.to_string());
                    let secret = ctx.secret.lock().await.get(iid).cloned();
                    if secret.is_some() {
                        nonce = random_hex(16);
                        send_text(&tx, json!({ "t": "challenge", "nonce": nonce }).to_string());
                        continue;
                    }
                    if ctx.insecure_dev_auto_pair {
                        let fresh = random_hex(32);
                        ctx.secret.lock().await.insert(iid.to_string(), fresh.clone());
                        set_paired(&ctx, &iid, tx.clone(), true).await;
                        paired = true;
                        send_text(&tx, json!({ "t": "paired", "secret": fresh, "installationId": iid }).to_string());
                        log(&ctx, "warning", &format!("DEV AUTO-PAIR for {iid}"));
                        continue;
                    }
                    let code = random_pairing_code();
                    ctx.pairing_codes
                        .lock()
                        .await
                        .insert(iid.to_string(), (code.clone(), now_ms() + 10 * 60_000));
                    log(&ctx, "info", &format!("pairing code requested for {iid}"));
                    send_text(&tx, json!({ "t": "pairing_code_required" }).to_string());
                    continue;
                }
                "challenge_response" => {
                    let Some(iid) = installation_id.clone() else { break };
                    let secret = ctx.secret.lock().await.get(&iid).cloned().unwrap_or_default();
                    let expected = hmac_hex(&secret, &nonce);
                    let provided = parsed.get("nonceHmac").and_then(|v| v.as_str()).unwrap_or("");
                    if !timing_safe_eq(provided, &expected) {
                        log(&ctx, "warning", "challenge failed");
                        break;
                    }
                    set_paired(&ctx, &iid, tx.clone(), true).await;
                    paired = true;
                    send_text(&tx, json!({ "t": "paired", "installationId": iid }).to_string());
                    continue;
                }
                "pairing_code" => {
                    let iid = parsed.get("installationId").and_then(|v| v.as_str());
                    let code = parsed.get("code").and_then(|v| v.as_str());
                    let (Some(iid), Some(code)) = (iid, code) else { break };
                    let code_upper = code.to_uppercase();
                    let mut external = ctx.external_codes.lock().await;
                    let ext_match = external
                        .iter()
                        .position(|(c, exp)| now_ms() < *exp && timing_safe_eq(&code_upper, c));
                    let mut accepted = false;
                    if let Some(idx) = ext_match {
                        external.remove(idx);
                        accepted = true;
                    }
                    drop(external);
                    if !accepted {
                        let mut codes = ctx.pairing_codes.lock().await;
                        match codes.get(iid) {
                            Some((expected, expires))
                                if now_ms() < *expires && timing_safe_eq(&code_upper, expected) =>
                            {
                                codes.remove(iid);
                                accepted = true;
                            }
                            _ => {
                                codes.remove(iid);
                            }
                        }
                    }
                    if !accepted {
                        log(&ctx, "warning", "bad pairing code");
                        break;
                    }
                    let fresh = random_hex(32);
                    ctx.secret.lock().await.insert(iid.to_string(), fresh.clone());
                    set_paired(&ctx, iid, tx.clone(), true).await;
                    paired = true;
                    installation_id = Some(iid.to_string());
                    send_text(&tx, json!({ "t": "paired", "secret": fresh, "installationId": iid }).to_string());
                    log(&ctx, "info", &format!("paired {iid}"));
                    continue;
                }
                _ => break,
            }
        }

        if !paired {
            break;
        }
        let Some(iid) = installation_id.clone() else { break };
        if !validate_envelope(&parsed, false) {
            break;
        }
        let kind = parsed["kind"].as_str().unwrap_or("").to_string();
        let callback = ctx.on_event.lock().await.clone();
        if let Some(cb) = callback {
            cb(&iid, parsed);
        }
    }

    if let Some(iid) = installation_id {
        ctx.clients.write().await.remove(&iid);
        log(&ctx, "info", &format!("client disconnected: {iid}"));
        let callback = ctx.on_disconnect.lock().await.clone();
        if let Some(cb) = callback {
            cb(&iid);
        }
    }
    drop(tx);
    let _ = writer_task.await;
    Ok(())
}

async fn set_paired(
    ctx: &Arc<BridgeCtx>,
    iid: &str,
    tx: mpsc::UnboundedSender<String>,
    connected: bool,
) {
    let mut clients = ctx.clients.write().await;
    if connected {
        clients.insert(iid.to_string(), tx);
    } else {
        clients.remove(iid);
    }
}

fn origin_allowed(ctx: &Arc<BridgeCtx>, origin: &str) -> bool {
    if ctx.allow_any_extension || ctx.insecure_dev_auto_pair {
        return true;
    }
    let Some(id) = origin
        .strip_prefix("chrome-extension://")
        .or_else(|| origin.strip_prefix("edge-extension://"))
        .map(|s| s.to_string())
    else {
        return false;
    };
    ctx.allowed_extension_ids.is_empty() || ctx.allowed_extension_ids.contains(&id)
}

fn validate_envelope(env: &Value, direction_d2c: bool) -> bool {
    if env.get("version").and_then(|v| v.as_u64()) != Some(1) {
        return false;
    }
    let direction = env.get("direction").and_then(|v| v.as_str()).unwrap_or("");
    let iid = env.get("installationId").and_then(|v| v.as_str()).unwrap_or("");
    let kind = env.get("kind").and_then(|v| v.as_str()).unwrap_or("");
    let payload = env.get("payload");
    if iid.len() < 8 || payload.is_none() || !payload.unwrap().is_object() {
        return false;
    }
    if direction_d2c {
        direction == "d2c" && COMMAND_KINDS.contains(&kind)
    } else {
        direction == "c2d" && EVENT_KINDS.contains(&kind)
    }
}

/// Send a desktop->extension command envelope to a connected installation.
pub async fn send_command(
    ctx: &Arc<BridgeCtx>,
    installation_id: &str,
    kind: &str,
    payload: Value,
    request_id: Option<&str>,
) -> bool {
    let mut map = Map::new();
    map.insert("version".into(), json!(1));
    map.insert("direction".into(), json!("d2c"));
    map.insert("installationId".into(), json!(installation_id));
    map.insert("kind".into(), json!(kind));
    map.insert("payload".into(), payload);
    map.insert("sentAt".into(), json!(chrono::Utc::now().to_rfc3339()));
    if let Some(rid) = request_id {
        map.insert("requestId".into(), json!(rid));
    }
    let env = Value::Object(map);
    if !validate_envelope(&env, true) {
        return false;
    }
    let tx = ctx.clients.read().await.get(installation_id).cloned();
    match tx {
        Some(tx) => {
            let _ = tx.send(env.to_string());
            true
        }
        None => false,
    }
}

pub async fn connected_installations(ctx: &Arc<BridgeCtx>) -> Vec<String> {
    ctx.clients.read().await.keys().cloned().collect()
}

/// Send a command and await the extension's `response` envelope (correlated
/// via requestId). Fails fast when the extension is not connected.
pub async fn send_command_with_response(
    ctx: &Arc<BridgeCtx>,
    installation_id: &str,
    kind: &str,
    payload: Value,
    timeout_ms: u64,
) -> Result<Value, String> {
    let request_id = random_hex(16);
    let (tx, rx) = tokio::sync::oneshot::channel::<Value>();
    ctx.pending.lock().await.insert(request_id.clone(), tx);
    let sent = send_command(ctx, installation_id, kind, payload, Some(&request_id)).await;
    if !sent {
        ctx.pending.lock().await.remove(&request_id);
        return Err("extension not connected".into());
    }
    match tokio::time::timeout(std::time::Duration::from_millis(timeout_ms), rx).await {
        Ok(Ok(response)) => Ok(response),
        Ok(Err(_)) => Err("command channel dropped".into()),
        Err(_) => {
            ctx.pending.lock().await.remove(&request_id);
            Err(format!("command {kind} timed out after {timeout_ms}ms"))
        }
    }
}