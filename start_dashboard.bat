@echo off
chcp 65001 >nul
echo ============================================================
echo   Gold V1 Trading Dashboard — Starting Local Server...
echo ============================================================
start "" "http://127.0.0.1:8765"
python "%~dp0server.py"
pause
