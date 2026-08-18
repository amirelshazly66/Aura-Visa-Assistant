import { startSimulator } from './server';

const PORT = Number(process.env.AURA_SIM_PORT ?? 4110);

const sim = await startSimulator(PORT);
console.log(`AURA simulator running at ${sim.url}`);
console.log(`availability: ${sim.state.availability}`);

process.on('SIGINT', async () => {
  await sim.stop();
  process.exit(0);
});