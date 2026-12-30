# Legwork's installer moved to legwork/install.ps1. This only fetches and runs that one, for whoever still has the old line.
$raw = if ($env:LEGWORK_RAW) { $env:LEGWORK_RAW } else { 'https://raw.githubusercontent.com/kentarororo/legwork/main' }
$new = $null
for ($i = 1; -not $new; $i++) { try { $new = Invoke-RestMethod "$raw/legwork/install.ps1" } catch { if ($i -ge 5) { throw }; Start-Sleep -Seconds (3 * $i) } }
Invoke-Expression $new
