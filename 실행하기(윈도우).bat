@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js가 필요해요. https://nodejs.org 에서 LTS를 설치한 뒤 다시 실행하세요. & start https://nodejs.org & pause & exit /b)
echo Z-스쿨 서버를 켭니다. 이 창을 닫으면 게임이 꺼져요.
start "" http://localhost:3000/teacher
node server.js
pause
