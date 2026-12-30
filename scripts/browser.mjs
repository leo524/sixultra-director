// Standalone workbench resolves Playwright from its configured workspace.
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
export function launch() {
  return createRequire(resolve("package.json"))("playwright").chromium.launch();
}
