@echo off
cd /d "%~dp0"
chcp 65001 >nul
node --no-warnings -e "fetch('http://127.0.0.1:17963/state',{method:'POST',headers:{'Content-Type':'application/json','X-Desk':'1',Origin:'http://127.0.0.1:17963'},body:'{}',signal:AbortSignal.timeout(1500)}).then(r=>r.json()).then(d=>{process.exitCode=d.version===2.1?0:1}).catch(()=>process.exitCode=1)"
if not errorlevel 1 (
  rundll32.exe url.dll,FileProtocolHandler http://127.0.0.1:17963/
  exit /b 0
)
node --no-warnings server.mjs
if errorlevel 1 pause
