#!/bin/zsh
# 使用已安装版本的 Node、部署配置和 launchd 模板，可脱离源码目录单独执行。
set -eu
umask 077
if [[ "$OSTYPE" != darwin* || "$EUID" == 0 ]]; then
  print -u2 "请在发布 Mac 的登录桌面中以部署用户执行，不要使用 sudo 启动脚本。"
  exit 1
fi
case "${1:-}" in
  agent|daemon) ;;
  *) print -u2 "用法：zsh switch-mode.sh agent 或 zsh switch-mode.sh daemon"; exit 1 ;;
esac
base="$HOME/Library/Application Support/SparkleHub"
cd "$base/current"
zmodload zsh/system
: >> "$base/deploy.lock"
zsystem flock -t 0 -f lockfd "$base/deploy.lock" || { print -u2 "另一个部署操作正在执行"; exit 1; }
# 保留终端标准输入，供 sudo 交互使用。
./node --input-type=module -e "$(cat <<'JS'
import {execFileSync,spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {userInfo} from 'node:os'
import {join} from 'node:path'
import {job,render} from './scripts/deploy.mjs'
const user=userInfo()
const base=join(user.homedir,'Library/Application Support/SparkleHub')
const configFile=join(base,'config.json')
const config=JSON.parse(readFileSync(configFile,'utf8'))
const agent=process.argv[1]==='agent'
const id=randomUUID()
const invoke=(file,args)=>execFileSync(file,args,{stdio:'inherit'})
const ctl=(...args)=>invoke('./node',['scripts/deploy.mjs',...args])
const loaded=target=>spawnSync('/bin/launchctl',['print',target],{stdio:'ignore'}).status===0
const gui='gui/'+user.uid
const spec=job(base,agent)
const location=mode=>join(mode?join(user.homedir,'Library/LaunchAgents'):'/Library/LaunchDaemons',spec.Label+'.plist')
const old=location(!agent),next=location(agent)
const target=(agent?gui:'system')+'/'+spec.Label
const source=(agent?'system':gui)+'/'+spec.Label
const asOwner=(mode,file,args)=>mode?invoke(file,args):invoke('/usr/bin/sudo',[file,...args])
const save=value=>{
 const tmp=configFile+'.'+randomUUID()
 writeFileSync(tmp,JSON.stringify(value,null,2),{mode:0o600,flag:'wx'})
 renameSync(tmp,configFile)
}
function move(mode,from,to){
 if(existsSync(to))throw Error('目标文件已存在，未覆盖 '+to)
 asOwner(mode,'/bin/mv',['-n',from,to])
 if(existsSync(from)||!existsSync(to))throw Error('无法移动启动配置 '+from)
}
function switchMode(){
 if(typeof config.agent!=='boolean'||process.env.HOME!==user.homedir)throw Error('请核对部署账户和配置文件')
 if(config.agent===agent){console.log('已经是所选模式');ctl('status');return}
 if(!loaded(gui))throw Error('请先使用部署账户登录 macOS 桌面')
 if(!existsSync(old)||existsSync(next)||loaded(target))throw Error('原任务缺失或目标任务已存在，未切换')
 // 使用原部署脚本核对服务的用户名、程序路径及标签。
 ctl('status')
 const prepared=join(base,'mode-'+id+'.plist')
 writeFileSync(prepared,render(spec),{mode:0o600,flag:'wx'})
 invoke('/usr/bin/plutil',['-lint',prepared])
 if(agent)mkdirSync(join(user.homedir,'Library/LaunchAgents'),{recursive:true})
 invoke('/usr/bin/sudo',['-v'])
 const running=loaded(source)
 const backup=old+'.disabled-'+id
 let moved=false,installed=false,saved=false
 try{
   // 原服务停止时也检查端口，避免误停手动启动的进程。
   ctl('stop')
   move(!agent,old,backup)
   moved=true
   asOwner(agent,'/usr/bin/install',agent?['-m','600',prepared,next]:['-o','root','-g','wheel','-m','644',prepared,next])
   installed=true
   save({...config,agent})
   saved=true
   ctl('start')
 }catch(e){
   if(moved){
     console.error('切换中断，正在恢复原模式。原启动文件备份：'+backup)
     if(installed&&loaded(target))ctl('stop')
     if(installed)move(agent,next,next+'.disabled-'+id)
     move(!agent,backup,old)
     if(saved)save(config)
   }
   if(running&&!loaded(source))ctl('start')
   throw e
 }
 console.log('已切换为'+(agent?'用户登录后启动':'系统开机启动')+'，请重新登录管理页面并检测证书。')
}
try{switchMode()}catch(e){console.error('切换失败：'+e.message);process.exitCode=1}
JS
)" "$1"
