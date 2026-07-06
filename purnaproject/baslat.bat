@echo off
title Köstebek Kim? - Oyun Sunucusu
echo ======================================================
echo           KÖSTEBEK KİM? PARTİ OYUNU BAŞLATICI
echo ======================================================
echo.
echo Bu betik, Web Speech API (Mikrofon Dinleme) özelliğinin
echo tarayıcınızda kararlı çalışması için yerel bir sunucu başlatır.
echo.
echo Sunucu başlatılıyor, lütfen bekleyin...
echo Sunucuyu kapatmak için bu pencereyi kapatabilirsiniz.
echo ======================================================
echo.

REM Sunucuyu arka planda başlat
start /B python server.py

REM Sunucunun ayağa kalkması için birkaç saniye bekle,
REM sonra tarayıcıyı aç (böylece "bağlantı hatası" yaşanmaz)
timeout /t 2 /nobreak >nul

echo Tarayıcınız açılıyor: http://localhost:8000
start http://localhost:8000

echo.
echo Sunucu arka planda çalışıyor. Bu pencereyi kapatırsan sunucu da durur.
pause >nul
