@echo off
cd /d "%~dp0"
start "" /min powershell -WindowStyle Hidden -c "$l=New-Object Net.HttpListener;$l.Prefixes.Add('http://localhost:8080/');$l.Start();while($l.IsListening){$c=$l.GetContext();$u=$c.Request.Url.LocalPath.TrimStart('/');if(!$u){$u='index.html'};$p=Join-Path '.' $u;if(!(Test-Path $p)){$p+='.html'};if(Test-Path $p -PathType Leaf){$b=[IO.File]::ReadAllBytes($p);$c.Response.ContentType=switch([IO.Path]::GetExtension($p)){'.html'{'text/html;charset=utf-8'}'.css'{'text/css;charset=utf-8'}'.js'{'application/javascript;charset=utf-8'}default{'application/octet-stream'}};$c.Response.OutputStream.Write($b,0,$b.Length)}else{$c.Response.StatusCode=404};$c.Response.Close()}"
timeout /t 1 /nobreak >nul
start chrome "http://localhost:8080/"
