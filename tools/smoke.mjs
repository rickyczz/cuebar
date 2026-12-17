// SPDX-License-Identifier: GPL-3.0-or-later
import {createRequire} from 'node:module';
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const require=createRequire(import.meta.url);
const binary=process.env.CUEBAR_ELECTRON || require('electron');
const data=mkdtempSync(path.join(tmpdir(),'cuebar-test-'));
const args=['tools/electron-smoke.cjs','--cuebar-self-test','--disable-gpu','--disable-dev-shm-usage',
  '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required'];
if(process.platform==='linux')args.push('--ozone-platform=headless');
mkdirSync('artifacts',{recursive:true});
try {
 const test=spawnSync(binary,args,{stdio:'inherit',env:{...process.env,CUEBAR_TEST_DATA:data},timeout:120000});
 if(test.error)throw test.error;
 process.exitCode=test.status??1;
} finally {rmSync(data,{recursive:true,force:true,maxRetries:3,retryDelay:250});}

