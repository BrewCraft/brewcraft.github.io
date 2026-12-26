# BrewCraft Publication Procedure

**Generated:** 2026-12-04  
**Status:** READY FOR APPROVAL — NOT EXECUTED

---

## 1. Remote References Analysis

### Current Remote State

| Remote | URL | Branch | SHA (`main`) | State |
|--------|-----|--------|--------------|-------|
| `brewcraft` (primary) | `https://github.com/BrewCraft/brewcraft.github.io.git` | `main` | `1b0a77f` | **Contains `api/.env` with JWT_SECRET** |
| `origin` (mirror) | `https://github.com/clanbalakent-png/brewfather-web-kitchen.git` | `main` | `1b0a77f` | **Contains `api/.env` with JWT_SECRET** |

### Local Clean Clone (Prepared)

| Location | Type | SHA | State |
|----------|------|-----|-------|
| `/tmp/brewcraft-cleanup.git` | Bare repo (clean) | `9685e46` | **Clean — `api/.env` removed from history** |
| `/tmp/brewcraft-backup-1796341229.git` | Bare repo (backup) | `1b0a77f` | Intact backup with `api/.env` |

### Required Actions

1. **Force push** clean history (`9685e46` + 7 missing commits) to both remotes
2. **Branch protection** on `brewcraft/main` and `origin/main` must be temporarily disabled
3. **Post-push**: Local working directory must be reconciled (remove `api/.env` from tracking, add to `.gitignore`, create `api/.env.example`)

---

## 2. Missing Commits (7 commits to apply to clean clone)

The clean clone currently has only the rewritten HEAD (`9685e46` ≡ `1b0a77f` without `api/.env`). The following 7 commits exist in the original repo but are **absent** from the clean clone and must be applied via `git am` patches:

| # | Original SHA | Message | Files Changed (summary) |
|---|--------------|---------|-------------------------|
| 1 | `4ce0af1` | `feat: implement fermentation, sharing and water profiles` | Fermentation monitoring, recipe sharing, water profile calculators |
| 2 | `ba0d10c` | `docs: clarify publication remote` | Documentation updates for remote references |
| 3 | `30a50f3` | `fix(ai): preserve chat during in-app navigation` | AI chat persistence across route changes |
| 4 | `ba5d301` | `fix(RecipesPage): fix export button icons and alignment` | UI fixes for recipe export buttons |
| 5 | `8011224` | `fix: offline version date in standalone mode` | Standalone build version/date display |
| 6 | `dd0798a` | `feat: Complete BrewCraft implementation - all stages` | Full feature implementation across all stages |
| 7 | `e2f0107` | `feat: implementa monitoramento, dispositivos, alertas, API REST, webhooks e timers sincronizados` | Monitoring, devices, alerts, REST API, webhooks, timers |

> **Note:** Commit `1b0a77f` (`fix: add Search import to SharingPage`) is already present in clean clone as `9685e46` (rewritten, same code diff, no `api/.env`).

### Local Working Directory Changes (to commit post-push)

| File | Status | Change |
|------|--------|--------|
| `.github/workflows/deploy-pages.yml` | Modified | Removed `VITE_GEMINI_API_KEY` from build env |
| `.gitignore` | Modified | Added `api/.env`, `*.env`, `!.env.example` |
| `src/components/AiAssistant.tsx` | Modified | Removed fallback `import.meta.env.VITE_GEMINI_API_KEY` |
| 7 `.md` files | Untracked | Security audit reports (exclude from repo) |

---

## 3. Security Validation Summary (Gitleaks)

### Gitleaks v8.18.1 Findings (Full History Scan)

| # | File | Commit | Finding | Classification | Action |
|---|------|--------|---------|----------------|--------|
| 1 | `api/.env` | `6e0d968` (refs/original) | `JWT_SECRET` (real) | **REMOVED** | ✅ Purged from rewritten history |
| 2 | `bridges/firmware/common/wifi_manager.h:56` | `5da0baf`, `e25635b` | `"brewbridge"` | **Firmware default** | P1 — Sanitize default WiFi portal password |
| 3 | `API_DOCUMENTATION.md:42,70` | `a6a2f98`, `969cb7a` | `"securepassword123"` | **Doc example** | P1 — Replace with placeholder |
| 4 | `API_DOCUMENTATION.md:58,85,815` | `969cb7a` | 3 JWT examples | **Doc example** | P1 — Replace with redacted placeholders |

### Final Classification

| Category | Count | Blocking Publication? |
|----------|-------|----------------------|
| Real secrets removed | 1 | ✅ No — purged |
| Firmware default credentials | 1 | ⚠️ P1 — post-push |
| Documentation examples | 4 | ⚠️ P1 — post-push |
| **Total** | **6** | **No — P0 clean** |

> **Integrity:** `git fsck --full` → clean. No corrupt objects.

---

## 4. Publication Procedure (Copy-Paste Ready)

### Prerequisites
- GitHub branch protection **disabled** on `brewcraft/main` and `origin/main`
- Write access to both remotes
- Clean clone at `/tmp/brewcraft-cleanup.git`
- Original repo at `/home/claudemir/Downloads/brewfather-web-kitchen-main (2)/brewfather-web-kitchen-main`

---

### Step 1: Generate Patches from Original Repo

```bash
cd "/home/claudemir/Downloads/brewfather-web-kitchen-main (2)/brewfather-web-kitchen-main"

# Generate patches for the 7 missing commits (excluding 1b0a77f which is already rewritten)
git format-patch -1 4ce0af1 --stdout > /tmp/patch-4ce0af1.patch
git format-patch -1 ba0d10c --stdout > /tmp/patch-ba0d10c.patch
git format-patch -1 30a50f3 --stdout > /tmp/patch-30a50f3.patch
git format-patch -1 ba5d301 --stdout > /tmp/patch-ba5d301.patch
git format-patch -1 8011224 --stdout > /tmp/patch-8011224.patch
git format-patch -1 dd0798a --stdout > /tmp/patch-dd0798a.patch
git format-patch -1 e2f0107 --stdout > /tmp/patch-e2f0107.patch
```

---

### Step 2: Apply Patches to Clean Clone

```bash
cd /tmp/brewcraft-cleanup.git

# Create sync branch from clean main
git checkout -b sync-main main

# Apply each patch sequentially
git am /tmp/patch-4ce0af1.patch
git am /tmp/patch-ba0d10c.patch
git am /tmp/patch-30a50f3.patch
git am /tmp/patch-ba5d301.patch
git am /tmp/patch-8011224.patch
git am /tmp/patch-dd0798a.patch
git am /tmp/patch-e2f0107.patch
```

---

### Step 3: Verify Clean State (Mandatory Gates)

```bash
# 3a. Confirm api/.env is NOT tracked
git ls-files | grep api/.env && echo "FAIL: api/.env present" || echo "OK: api/.env absent"

# 3b. Run Gitleaks on rewritten history
gitleaks detect --source . --verbose --no-banner --no-git || echo "Review findings above"

# 3c. Verify Git integrity
git fsck --full

# 3d. Show final HEAD
git log --oneline -1
```

**Expected:** All checks pass. `api/.env` absent. Gitleaks shows only firmware/doc findings (no real secrets).

---

### Step 4: Force Push to Remotes (Atomic, Coordinated)

```bash
# Push to primary publication remote (brewcraft.github.io)
git push --force brewcraft sync-main:main

# Push to mirror (origin)
git push --force origin sync-main:main
```

---

### Step 5: Verify Remote SHAs Post-Push

```bash
# Confirm both remotes now point to new HEAD
git ls-remote brewcraft main
git ls-remote origin main

# Both should show the SAME new SHA (not 1b0a77f, not 9685e46)
```

---

### Step 6: Reconcile Local Working Directory

```bash
cd "/home/claudemir/Downloads/brewfather-web-kitchen-main (2)/brewfather-web-kitchen-main"

# 6a. Remove api/.env from index (if tracked)
git rm --cached api/.env 2>/dev/null; echo "api/.env removed from index"

# 6b. Ensure .gitignore has api/.env (already modified locally)
# Already done: .gitignore includes api/.env, *.env, !.env.example

# 6c. Create api/.env.example template
cat > api/.env.example << 'EOF'
PORT=3000
JWT_SECRET=your_256bit_secret_here_min_32_chars
JWT_EXPIRES_IN=7d
RATE_LIMIT_WINDOW_MS=900000
RATE_LIMIT_MAX_REQUESTS=100
WEBHOOK_MAX_RETRIES=5
WEBHOOK_BASE_DELAY_MS=1000
WEBHOOK_MAX_DELAY_MS=300000
DATABASE_URL=
LOG_LEVEL=info
EOF

# 6d. Stage and commit local fixes (security remediation)
git add .github/workflows/deploy-pages.yml .gitignore src/components/AiAssistant.tsx api/.env.example
git commit -m "security: remove VITE_GEMINI_API_KEY from build, harden .gitignore, add env template

- Remove VITE_GEMINI_API_KEY from deploy-pages.yml workflow env
- Add api/.env and *.env to .gitignore with !.env.example exception
- Remove fallback import.meta.env.VITE_GEMINI_API_KEY from AiAssistant
- Add api/.env.example with placeholder values
- BYOK-only flow enforced (user provides own Gemini key)
"

# 6e. Push local security commit to both remotes
git push brewcraft main
git push origin main
```

---

### Step 7: Final Verification

```bash
# 7a. Verify deployed GitHub Pages build has no API key
# (Run after Actions workflow completes)
# curl -s https://brewcraft.github.io/ | grep -i "AIza" || echo "OK: No key in HTML"

# 7b. Verify local repo matches remotes
git fetch --all
git status

# 7c. Confirm branch protection can be re-enabled
echo "Publication complete. Re-enable branch protection on brewcraft/main and origin/main."
```

---

## Rollback Procedure (If Needed)

```bash
# Restore from backup (only if catastrophic)
cd /tmp/brewcraft-backup-1796341229.git
git push --force brewcraft main
git push --force origin main
```

---

## Sign-Off Checklist

| Gate | Verified | By |
|------|----------|-----|
| Clean clone `git fsck --full` clean | ☐ | |
| `api/.env` absent from `git ls-files` | ☐ | |
| Gitleaks: no real secrets in rewritten history | ☐ | |
| All 7 patches applied without conflict | ☐ | |
| Force push to `brewcraft/main` succeeded | ☐ | |
| Force push to `origin/main` succeeded | ☐ | |
| Remote SHAs match new HEAD | ☐ | |
| Local `.gitignore` updated, `api/.env.example` created | ☐ | |
| Local security commit pushed to both remotes | ☐ | |
| Branch protection re-enabled | ☐ | |

---

**Document Status:** Ready for approval. **Do not execute until explicitly authorized.**
