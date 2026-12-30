# Fetch only build inputs on a fresh CI runner. The product never executes this script.
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if (Test-Path deps) { throw 'Use a clean checkout. Local dependency caches must stay untouched.' }
New-Item -ItemType Directory deps,deps/test | Out-Null
$nuget = 'https://api.nuget.org/v3-flatcontainer'
Invoke-WebRequest "$nuget/microsoft.web.webview2/1.0.3405.78/microsoft.web.webview2.1.0.3405.78.nupkg" -OutFile deps/webview2.zip
Invoke-WebRequest "$nuget/yamldotnet/16.3.0/yamldotnet.16.3.0.nupkg" -OutFile deps/yamldotnet.16.3.0.nupkg
# build.ps1 checks the two package hashes before extracting them, plus every distributed PDF.js file.
& npm.cmd install --prefix deps/test --ignore-scripts --no-audit --no-fund --no-save --omit=optional playwright@1.62.1 docx@9.6.1 pngjs@7.0.0 pdf-lib@1.17.1 pdfjs-dist@5.6.205
if ($LASTEXITCODE) { throw 'Dependency preparation failed' }
Copy-Item -LiteralPath deps/test/node_modules/pdfjs-dist -Destination deps/pdfjs -Recurse
