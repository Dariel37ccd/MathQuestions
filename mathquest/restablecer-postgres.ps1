# Restablece la contrasena del usuario "postgres" de PostgreSQL (Windows).
# Hace una copia de pg_hba.conf, abre el acceso local un momento, cambia la contrasena,
# y SIEMPRE devuelve pg_hba.conf a como estaba.
$ErrorActionPreference = 'Stop'

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Write-Host 'Haz clic derecho en RESTABLECER-POSTGRES.bat y elige "Ejecutar como administrador".' -ForegroundColor Yellow; exit 1 }

$hba = Get-ChildItem 'C:\Program Files\PostgreSQL\*\data\pg_hba.conf' -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
if (-not $hba) { Write-Host 'No encontre PostgreSQL en C:\Program Files\PostgreSQL.' -ForegroundColor Red; exit 1 }
$ver = Split-Path (Split-Path $hba.FullName -Parent) -Parent | Split-Path -Leaf
$bin = "C:\Program Files\PostgreSQL\$ver\bin\psql.exe"
$svc = Get-Service | Where-Object { $_.Name -like 'postgresql*' } | Select-Object -First 1
if (-not $svc -or -not (Test-Path $bin)) { Write-Host 'No encontre el servicio o psql.exe de PostgreSQL.' -ForegroundColor Red; exit 1 }
Write-Host "PostgreSQL $ver, servicio $($svc.Name)"

$p1 = Read-Host 'Contrasena NUEVA para postgres (minimo 8, no se muestra)' -AsSecureString
$p2 = Read-Host 'Repitela' -AsSecureString
$a = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p1))
$b = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($p2))
if ($a.Length -lt 8) { Write-Host 'Debe tener al menos 8 caracteres.' -ForegroundColor Red; exit 1 }
if ($a -ne $b) { Write-Host 'No coinciden.' -ForegroundColor Red; exit 1 }

$backup = "$($hba.FullName).copia-mathquest"
Copy-Item $hba.FullName $backup -Force
$done = $false
try {
  $lines = Get-Content $hba.FullName
  $new = $lines | ForEach-Object {
    if ($_ -match '^\s*host\s+all\s+all\s+(127\.0\.0\.1/32|::1/128)\s+') { $_ -replace '(scram-sha-256|md5|password)\s*$', 'trust' } else { $_ }
  }
  Set-Content -Path $hba.FullName -Value $new -Encoding ASCII
  Restart-Service $svc.Name -Force
  Start-Sleep -Seconds 6
  $sqlPass = $a.Replace("'", "''")
  $env:PGPASSWORD = ''
  & $bin -h 127.0.0.1 -U postgres -d postgres -w -c "ALTER USER postgres PASSWORD '$sqlPass'"
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo cambiar la contrasena.' }
  $done = $true
}
finally {
  Copy-Item $backup $hba.FullName -Force
  Restart-Service $svc.Name -Force
  Start-Sleep -Seconds 5
  Write-Host 'pg_hba.conf restaurado a su estado original.'
}
if ($done) {
  $env:PGPASSWORD = $a
  & $bin -h 127.0.0.1 -U postgres -d postgres -w -c 'select 1' | Out-Null
  if ($LASTEXITCODE -eq 0) { Write-Host 'LISTO: la contrasena nueva funciona. Anotala y usala en INICIAR.bat.' -ForegroundColor Green }
  else { Write-Host 'Se cambio, pero no pude verificarla. Prueba con INICIAR.bat.' -ForegroundColor Yellow }
}
