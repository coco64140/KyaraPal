# Crée la clé de signature Android de KyaraPal et l'enregistre dans les secrets GitHub du dépôt.
# A lancer une seule fois, depuis la racine du dépôt :  & .\scripts\setup-android-signing.ps1
# Gardez une copie du keystore et du mot de passe : sans eux, impossible de publier une mise à jour de l'APK.
$ErrorActionPreference = 'Stop'

$gh = 'C:\Program Files\GitHub CLI\gh.exe'
$keystore = Join-Path $env:USERPROFILE 'kyarapal-release.keystore'
$alias = 'kyarapal'

if (Test-Path $keystore) { throw "Le keystore existe déjà : $keystore. Supprimez-le seulement si vous êtes sûr de ne plus en avoir besoin." }

$secure = Read-Host -AsSecureString 'Mot de passe du keystore (6 caractères minimum)'
$plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
if ($plain.Length -lt 6) { throw 'Mot de passe trop court.' }

# PKCS12 : la clé et le keystore partagent le même mot de passe.
$env:KP_STOREPASS = $plain
keytool -genkeypair -keystore $keystore -storetype PKCS12 -alias $alias -keyalg RSA -keysize 4096 -validity 10000 `
  -dname 'CN=KyaraPal' -storepass:env KP_STOREPASS -keypass:env KP_STOREPASS
Remove-Item Env:KP_STOREPASS
if ($LASTEXITCODE -ne 0) { throw 'keytool a échoué.' }

[Convert]::ToBase64String([IO.File]::ReadAllBytes($keystore)) | & $gh secret set ANDROID_KEYSTORE_BASE64
# --body : un passage par stdin ajouterait un retour à la ligne au mot de passe.
& $gh secret set ANDROID_KEYSTORE_PASSWORD --body $plain
& $gh secret set ANDROID_KEY_PASSWORD --body $plain
& $gh secret set ANDROID_KEY_ALIAS --body $alias

Write-Host "Clé créée : $keystore"
Write-Host 'Secrets GitHub enregistrés. Sauvegardez ce fichier et son mot de passe dans un endroit sûr.'
