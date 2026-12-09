# One-time: sign the Claude Code CLI in with your Claude Pro/Max account so
# ClipForge can use your subscription. Clears any CLAUDE_*/ANTHROPIC_* variables
# inherited from another app (e.g. the Claude desktop app) so the login is saved.
Get-ChildItem env: | Where-Object { $_.Name -match '^(CLAUDE|ANTHROPIC)' } | ForEach-Object {
    Remove-Item "env:$($_.Name)"
}
claude auth login
Write-Host ""
Write-Host "Login status:" -ForegroundColor Cyan
claude auth status
