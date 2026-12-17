// SPDX-License-Identifier: GPL-3.0-or-later
import {packager} from '@electron/packager';
import {execFileSync} from 'node:child_process';
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';

const cfg=JSON.parse(readFileSync('package.json','utf8'));
const platform=process.argv[2]||process.platform, arch=process.argv[3]||process.arch;
if(!['darwin','win32','linux'].includes(platform)||!['x64','arm64'].includes(arch))throw Error('Expected win32, darwin or linux and x64 or arm64.');
const name='Cuebar';
const out=path.resolve('dist');
const electronVersion=cfg.devDependencies.electron;
const electronZipDir=process.env.ELECTRON_ZIP_DIR;
if(electronZipDir){
  const archive='electron-v'+electronVersion+'-'+platform+'-'+arch+'.zip';
  const expected=JSON.parse(readFileSync('node_modules/electron/checksums.json','utf8'))[archive];
  const got=createHash('sha256').update(readFileSync(path.join(electronZipDir,archive))).digest('hex');
  if(!expected || got!==expected)throw Error('Invalid Electron runtime: '+archive);
}
const tmpdir=path.resolve('.cache','pack-'+platform+'-'+arch);
mkdirSync(tmpdir,{recursive:true});
const [folder]=await packager({tmpdir,
  dir:path.resolve('desktop'),out,name,executableName:name,platform,arch,electronVersion,electronZipDir,
  appVersion:cfg.version,overwrite:true,asar:false,prune:false,appBundleId:'io.github.rickyczz.cuebar',
  appCopyright:'Copyright 2026 Cuebar contributors',
  icon:path.resolve('desktop/assets/icon'),appCategoryType:'public.app-category.productivity',
  win32metadata:{CompanyName:'Cuebar contributors',FileDescription:'Cuebar presenter studio'},
  extendInfo:{NSMicrophoneUsageDescription:'Cuebar uses your microphone for speech guidance or for a recording you start.',
    NSCameraUsageDescription:'Cuebar uses your camera only when you start a rehearsal preview or recording.'}
});
if(!folder)throw Error('No package created.');
const mac=platform==='darwin';
const zip=path.join(out,name+'-'+cfg.version+'-'+({win32:'Windows',darwin:'macOS',linux:'Linux'}[platform])+'-'+arch+'.zip');
if(mac){
  const bundle=path.join(folder,name+'.app');
  // Local ad-hoc signatures only; no Developer ID certificate or notarization is implied.
  if(process.platform==='darwin'){
    execFileSync('/usr/bin/codesign',['--force','--deep','--sign','-',bundle],{stdio:'inherit'});
    execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{stdio:'inherit'});
  }else{
    if(!process.env.RCODESIGN)throw Error('For Mac packaging use macOS, or supply RCODESIGN for cross-signing.');
    execFileSync(process.env.RCODESIGN,['sign',bundle],{stdio:'inherit'});
  }
}
execFileSync(process.env.PYTHON || (process.platform==='win32'?'python':'python3'),['tools/archive.py',folder,zip],{stdio:'inherit'});
const hash=createHash('sha256').update(readFileSync(zip)).digest('hex');
writeFileSync(zip+'.sha256',hash+'  '+path.basename(zip)+'\n');
console.log('Packaged',zip,hash);

