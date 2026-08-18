import type { ElementSpec } from '@aura/validation';

/**
 * Visible text of a document: strips <script>, <style>, <noscript>,
 * <template> and hidden subtrees before returning textContent. Prevents inline
 * script source (which can contain literal strings like "no appointments
 * available") from being matched by text-based detectors.
 */
function isDocument(root: Document | Element): root is Document {
  return (root as Node).nodeType === 9;
}

export function visibleText(root: Document | Element): string {
  if (isDocument(root)) {
    const start = root.documentElement;
    if (!start) return '';
    return collectVisible(start);
  }
  return collectVisible(root);
}

function collectVisible(start: Element): string {
  const parts: string[] = [];
  const collect = (el: Element): void => {
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') return;
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return;
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === 3) {
        const text = node.textContent ?? '';
        if (text) parts.push(text);
      }
    }
    for (const child of Array.from(el.children)) collect(child);
  };
  collect(start);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Robust element resolution with documented priority:
 * 1. semantic role
 * 2. aria-label
 * 3. name attribute
 * 4. stable id
 * 5. stable data attributes
 * 6. visible text
 * 7. structural fallback (plain CSS)
 *
 * Avoids brittle nth-child selectors.
 */

const isVisibleTextNode = (el: Element): boolean => {
  const text = (el.textContent ?? '').trim();
  return text.length > 0 && text.length < 200;
};

function matchesTextCandidates(el: Element, candidates: string[]): boolean {
  const text = (el.textContent ?? '').trim();
  return candidates.some((c) => text === c || text.includes(c));
}

function byText(root: ParentNode, candidates: string[]): Element | null {
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, 1) ?? null; // 1 = NodeFilter.SHOW_ELEMENT
  if (!walker) return null;
  let best: Element | null = null;
  let bestLen = Infinity;
  let node: Node | null = walker.currentNode;
  while (node) {
    if (node.nodeType === 1) {
      const el = node as Element;
      if (isVisibleTextNode(el) && matchesTextCandidates(el, candidates)) {
        const len = (el.textContent ?? '').length;
        if (len < bestLen) {
          bestLen = len;
          best = el;
        }
      }
    }
    node = walker.nextNode();
  }
  return best;
}

export function queryBySpec(root: ParentNode, spec: ElementSpec): Element | null {
  const candidates: Element[] = [];

  if (spec.role) {
    root.querySelectorAll(`[role="${spec.role}"]`).forEach((el) => candidates.push(el));
  }
  if (spec.ariaLabel) {
    root.querySelectorAll(`[aria-label="${spec.ariaLabel}"]`).forEach((el) => candidates.push(el));
  }
  if (spec.name) {
    root.querySelectorAll(`[name="${spec.name}"]`).forEach((el) => candidates.push(el));
  }
  if (spec.id) {
    const el = root.ownerDocument?.getElementById(spec.id);
    if (el) candidates.push(el);
  }
  if (spec.dataAttribute) {
    root
      .querySelectorAll(`[data-${spec.dataAttribute}]`)
      .forEach((el) => {
        if (!spec.dataValue || el.getAttribute(`data-${spec.dataAttribute}`) === spec.dataValue) {
          candidates.push(el);
        }
      });
  }
  if (spec.textCandidates && spec.textCandidates.length > 0) {
    const el = byText(root, spec.textCandidates);
    if (el) candidates.push(el);
  }
  if (spec.structural) {
    for (const sel of spec.structural) {
      try {
        const el = root.querySelector(sel);
        if (el) {
          candidates.push(el);
          break;
        }
      } catch {
        // invalid selector in config - skip
      }
    }
  }

  for (const el of candidates) {
    if (el && el.isConnected) return el;
  }
  return candidates[0] ?? null;
}

export function queryAllBySpec(root: ParentNode, spec: ElementSpec): Element[] {
  const out: Element[] = [];
  const seen = new Set<Element>();

  if (spec.role) {
    root.querySelectorAll(`[role="${spec.role}"]`).forEach((el) => seen.add(el));
  }
  if (spec.ariaLabel) {
    root.querySelectorAll(`[aria-label="${spec.ariaLabel}"]`).forEach((el) => seen.add(el));
  }
  if (spec.name) {
    root.querySelectorAll(`[name="${spec.name}"]`).forEach((el) => seen.add(el));
  }
  if (spec.dataAttribute) {
    root
      .querySelectorAll(`[data-${spec.dataAttribute}]`)
      .forEach((el) => {
        if (!spec.dataValue || el.getAttribute(`data-${spec.dataAttribute}`) === spec.dataValue) {
          seen.add(el);
        }
      });
  }
  if (spec.textCandidates && spec.textCandidates.length > 0) {
    const el = byText(root, spec.textCandidates);
    if (el) seen.add(el);
  }
  if (spec.structural) {
    for (const sel of spec.structural) {
      try {
        root.querySelectorAll(sel).forEach((el) => seen.add(el));
      } catch {
        // ignore invalid selectors
      }
    }
  }
  out.push(...seen);
  return out;
}