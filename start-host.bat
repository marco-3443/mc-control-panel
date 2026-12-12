@echo off
chcp 65001 >nul
title Minecraft Local Host Agent + Cloudflare Tunnel

echo ==============================================================
echo   Minecraft Server Management System - Local Host Agent
echo ==============================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is not installed. Please install Node.js 20+ from https://nodejs.org/
  pause
  exit /b 1
)

cd /d "%~dp0backend"

if not exist ".env" (
  if exist ".env.example" (
    copy ".env.example" ".env" >nul
    echo [INFO] Created backend\.env from .env.example.
    echo [ACTION REQUIRED] Please set GITHUB_TOKEN inside backend\.env to enable automatic GitHub Pages tunnel sync.
    echo.
  )
)

if not exist "node_modules" (
  echo [INFO] Installing backend dependencies...
  call npm install
  if %errorlevel% neq 0 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

echo [INFO] Building TypeScript backend...
call npm run build
if %errorlevel% neq 0 (
  echo [ERROR] TypeScript build failed.
  pause
  exit /b 1
)

echo [INFO] Starting Host Agent and Cloudflare Quick Tunnel...
echo [INFO] Default Owner Login: admin / admin123
echo.
call npm run start
pause
