import { readFileSync, mkdirSync, copyFileSync, writeFileSync, cpSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { icons } from 'lucide';

const out = 'desktop/vendor';
mkdirSync(out, {recursive: true});
cpSync('licenses', 'desktop/NOTICE', {recursive:true});
copyFileSync('LICENSE', 'desktop/NOTICE/COPYING');
for (const [pkg, target] of [['lucide','Lucide'], ['fflate','fflate'], ['uuid','uuid'], ['@fontsource-variable/manrope','Manrope']]) {
  copyFileSync('node_modules/' + pkg + (pkg === 'uuid' ? '/LICENSE.md' : '/LICENSE'), 'desktop/NOTICE/' + target + '.txt');
}
copyFileSync('node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2', out + '/manrope.woff2');
copyFileSync('node_modules/fflate/esm/browser.js', out + '/unzip.mjs');
// Modified distribution of vosk-browser 0.0.8, 2026-12-17: keep the Emscripten runtime
// (requires dynamic bindings) off the renderer. Give its worker a fixed local URL.
const bundle=readFileSync('node_modules/vosk-browser/dist/vosk.js','utf8');
const embedded=/var WorkerFactory = createBase64WorkerFactory\('([A-Za-z0-9+/=]+)', null, false\);/.exec(bundle);
if(!embedded)throw Error('Unexpected speech runtime. Review before updating this package.');
const change='/* Cuebar, modified 2026-12-17: isolated local worker. vosk-browser 0.0.8, Apache-2.0. */\n';
writeFileSync(out+'/speech-worker.js',change+Buffer.from(embedded[1],'base64').toString('utf8'));
writeFileSync(out+'/speech.js',change+bundle.replace(embedded[0],
  "var WorkerFactory = function(){ return new Worker(new URL('vendor/speech-worker.js',location.href)); };"));
const used = ('Activity AlignLeft ArrowDown ArrowLeft ArrowRight ArrowUp AudioLines BookOpen Camera Check ChevronDown ChevronLeft ChevronRight ChevronsLeft ChevronsRight Circle CircleHelp Clipboard Clock Code Coffee Command Copy Cpu Download Ellipsis Eye EyeOff File FilePlus FileText FlipHorizontal FlipVertical FolderOpen GalleryVerticalEnd Gauge GripHorizontal HardDrive Headphones History Image Info Keyboard Layers LayoutDashboard LayoutPanelLeft Library Link List ListMusic Maximize MemoryStick Mic MicOff Minimize Minus Monitor MonitorPlay Moon Move Music NotepadText Package PanelLeft PanelsTopLeft Pause Pencil Pin PinOff Play Plus Presentation Radio Redo RefreshCw Repeat RotateCcw Search Settings Settings2 SkipBack SkipForward SlidersHorizontal Sparkles Square SquarePen Star StickyNote Sun Target Timer Trash Trash2 Type Undo Upload Video Volume2 WandSparkles Waves X Zap').split(' ');
const table = Object.fromEntries(used.map(name => {
  if (!icons[name]) throw Error('Unknown icon ' + name);
  return [name, icons[name]];
}));
writeFileSync(out + '/icons.mjs', 'export default ' + JSON.stringify(table) + ';\n');
execFileSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['tools/model.py'], {stdio:'inherit'});

