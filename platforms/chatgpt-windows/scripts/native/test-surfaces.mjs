import { exerciseSurfaces } from './surface-fixture.mjs';
import { mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { discoverApp } from '../../src/app.mjs';
import { launchIsolated } from '../../src/session.mjs';
import { registeredLauncher } from '../../src/windows.mjs';
import { verifyDebugListener, snapshotAppRoots, waitForDebugListenerClosed } from '../../src/verification.mjs';
import { connectRenderer } from '../../src/renderer.mjs';
import { loadLocalImage } from '../../src/media.mjs';
import { saveJson } from '../../src/preferences.mjs';

const root = resolve('.prism-probe', `surfaces-${randomUUID().slice(0,8)}`), owner = randomUUID();
await mkdir(root, { recursive: true });
let app, original, session, renderer;
const report = { result: 'failed', checks: {}, error: null };
try {
  app = await discoverApp(); original = await snapshotAppRoots(app.executable);
  session = await launchIsolated({ ...app, launchExecutable: await registeredLauncher() }, root);
  await verifyDebugListener(session.port,session.child.pid);
  renderer = await connectRenderer(session,{worldName:`prism-surfaces-${owner}`,signal:AbortSignal.timeout(45000)});
  await exerciseSurfaces(renderer,owner,await loadLocalImage(resolve('assets/prism-night.png')),report);
  report.result='passed';
}catch(error){report.error=error.stack;}
finally{
  renderer?.client.close();
  if(session){await session.stop();report.checks.listenerClosed=await waitForDebugListenerClosed(session.port);}
  if(app&&original)report.checks.originalAppProcessesPreserved=JSON.stringify(await snapshotAppRoots(app.executable))===JSON.stringify(original);
  await saveJson(join(root,'surface-report.json'),report);console.log(JSON.stringify({root,...report},null,2));
}
if(report.result!=='passed')process.exitCode=1;
