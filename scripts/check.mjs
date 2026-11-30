import {readdir} from 'node:fs/promises';import {spawnSync} from 'node:child_process';
function run(args){const r=spawnSync(process.execPath,args,{stdio:'inherit'});if(r.status!==0)process.exit(r.status??1);}
for(const p of ['server.mjs',...((await readdir('src')).filter(x=>x.endsWith('.js')).map(x=>'src/'+x)),...((await readdir('scripts')).filter(x=>x.endsWith('.mjs')).map(x=>'scripts/'+x))])run(['--check',p]);
run(['--test',...((await readdir('tests')).filter(x=>x.endsWith('.test.js')).map(x=>'tests/'+x))]);
