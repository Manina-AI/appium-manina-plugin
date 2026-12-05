#!/usr/bin/env node
// appium-manina login | logout | status: sign the plugin in to a Manina account (shared with the Manina CLI).
import { exec } from 'node:child_process';
import { forget, login, revokeSessionKey, savedAccount, sessionKey } from '../lib/auth.js';

const cmd = process.argv[2] || 'status';

function open(url) {
  console.log('Open this link to sign in:\n  ' + url);
  const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start ""' : 'xdg-open';
  exec(`${opener} "${url}"`, () => {});
}

if (cmd === 'login') {
  const session = await login(open);
  await sessionKey(session);
  console.log(`Signed in${session.account.email ? ' as ' + session.account.email : ''}. Calls use this account's credit.`);
} else if (cmd === 'logout') {
  await revokeSessionKey(savedAccount());
  console.log(forget() ? 'Signed out.' : 'Not signed in.');
} else if (cmd === 'status') {
  const a = savedAccount();
  if (process.env.MANINA_API_KEY) console.log('Using MANINA_API_KEY (API credit).');
  else console.log(a ? `Signed in${a.email ? ' as ' + a.email : ''} (account credit).` : 'Not signed in. Run: npx appium-manina login');
} else {
  console.log('Usage: appium-manina login | logout | status');
  process.exitCode = 2;
}
