#!/bin/zsh
cd "${0:A:h}" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export DESK_NO_OPEN=1
url=http://127.0.0.1:17963/
ready() { curl -fsS --max-time 2 "$url" 2>/dev/null | grep -q leads-ui.js }
if ready; then open "$url"; exit; fi
(
 for i in {1..50}; do
   sleep 0.2
   if ready; then open "$url"; break; fi
 done
) &
echo '请保留此窗口，按 Control+C 停止拾言。'
exec node --no-warnings server.mjs
