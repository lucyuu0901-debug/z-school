#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null; then echo "Node.js가 필요해요. https://nodejs.org 에서 설치하세요."; open https://nodejs.org; read; exit; fi
echo "Z-스쿨 서버를 켭니다. 이 창을 닫으면 게임이 꺼져요."
(sleep 2; open http://localhost:3000/teacher) &
node server.js
