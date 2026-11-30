@echo off
rem Lance le jeu : serveur + interface, puis ouvre le jeu dans une fenetre Chrome a part
rem (son propre profil, donc son propre processus graphique : il ne gene plus une video Twitch
rem ouverte dans le Chrome habituel). Sans Chrome : Edge, sinon le navigateur par defaut.
rem Options possibles, par exemple : jouer.cmd --nouvelle --vitesse-eco 1 --vitesse-flottes 1 --etalement 0
cd /d "%~dp0"

if not exist node_modules (
  echo Premier lancement : installation des dependances...
  call npm.cmd install
  if errorlevel 1 (
    echo L'installation a echoue.
    pause
    exit /b 1
  )
)

node serveur\src\main.ts --dev --ouvrir %*
pause
