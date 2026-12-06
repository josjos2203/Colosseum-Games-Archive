/* Stellaris Colosseum — Static Timeline Archive Application */

let archiveManifest = null;
let playersDirectory = null;
let currentMatchMeta = null;
let timelineData = null;
let globalDates = [];

let feedFilter = 'ALL';
let techFilter = 'ALL';
let showStartingTechs = false;
let lbSortKey = 'military_power';
let lbSortAsc = false;
let lbActiveOnly = true;
let rosterAliveOnly = false;

// Match Alerts state
const ALL_NOTIF_CATS = ['diplomacy', 'military', 'ascension', 'tech', 'firsts', 'milestones', 'government', 'megastructures', 'deficits'];
let hiddenNotifCats = new Set();
let notifMajorOnly = false;
let notifFirstsOnly = false;
let notifNewestFirst = true;

try {
    const savedHidden = JSON.parse(localStorage.getItem('colosseum_hidden_notif_cats') || '[]');
    if (Array.isArray(savedHidden)) {
        hiddenNotifCats = new Set(savedHidden.filter(c => ALL_NOTIF_CATS.includes(c)));
        if (hiddenNotifCats.has('firsts')) hiddenNotifCats.add('milestones');
    }
} catch (_) {}

// Visual Build Timeline state
let vtZoom = 44;
let vtShowEmpireRow = true;
let vtShowMegaRow = true;
let vtShowTechRows = true;
let vtTickRegistry = [];
let vtSelectedKey = null;

// Power Chart state
let chartMode = 'normalized';
let chartHoverIdx = -1;

// Playback state
let playTimer = null;

const closedFleetNames = new Set();

const DIPLO_EVENT_TYPES = new Set([
    'WAR_STARTED', 'WAR_JOINED', 'WAR_ENDED',
    'FEDERATION_FORMED', 'FEDERATION_JOINED', 'FEDERATION_LEFT', 'FEDERATION_DISBANDED',
    'DEFENSIVE_PACT_FORMED', 'DEFENSIVE_PACT_BROKEN',
    'NAP_FORMED', 'NAP_BROKEN'
]);
const EDICT_POLICY_EVENT_TYPES = new Set(['EDICT_ACTIVATED', 'EDICT_REMOVED', 'POLICY_CHANGED']);
const MEGA_EVENT_TYPES = new Set([
    'MEGASTRUCTURE_BUILT', 'MEGASTRUCTURE_UPGRADING', 'MEGASTRUCTURE_STAGE',
    'MEGASTRUCTURE_OVERCLOCK', 'MEGASTRUCTURE_CLAIMED',
    'MEGASTRUCTURE_CAPTURED', 'MEGASTRUCTURE_LOST'
]);

const resConfig = [
    { key: "energy", label: "Energy", icon: "/gfx/interface/icons/resources/energy.dds" },
    { key: "minerals", label: "Minerals", icon: "/gfx/interface/icons/resources/minerals.dds" },
    { key: "food", label: "Food", icon: "/gfx/interface/icons/resources/food.dds" },
    { key: "trade", label: "Trade", icon: "/gfx/interface/planetview/trade_value.dds" },
    { key: "alloys", label: "Alloys", icon: "/gfx/interface/icons/resources/alloys.dds" },
    { key: "consumer_goods", label: "Cons. Goods", icon: "/gfx/interface/icons/resources/consumer_goods.dds" },
    { key: "physics_research", label: "Physics", icon: "/gfx/interface/icons/resources/physics_research.dds" },
    { key: "society_research", label: "Society", icon: "/gfx/interface/icons/resources/society_research.dds" },
    { key: "engineering_research", label: "Engineering", icon: "/gfx/interface/icons/resources/engineering_research.dds" },
    { key: "unity", label: "Unity", icon: "/gfx/interface/icons/resources/unity.dds" },
    { key: "influence", label: "Influence", icon: "/gfx/interface/icons/resources/influence.dds" },
    { key: "minor_artifacts", label: "Artifacts", icon: "/gfx/interface/icons/resources/minor_artifacts.dds" },
    { key: "volatile_motes", label: "Motes", icon: "/gfx/interface/icons/resources/volatile_motes.dds" },
    { key: "exotic_gases", label: "Gases", icon: "/gfx/interface/icons/resources/exotic_gases.dds" },
    { key: "rare_crystals", label: "Crystals", icon: "/gfx/interface/icons/resources/rare_crystals.dds" },
    { key: "sr_zro", label: "Zro", icon: "/gfx/interface/icons/resources/sr_zro.dds" },
    { key: "nanites", label: "Nanites", icon: "/gfx/interface/icons/resources/nanites.dds" },
    { key: "sr_living_metal", label: "Living Metal", icon: "/gfx/interface/icons/resources/sr_living_metal.dds" }
];

// --- ASSET PATH RESOLUTION (WebP Static Assets) ---
function resolveAssetUrl(path) {
    if (!path) return '';
    const s = String(path).trim().replace(/\\/g, '/');
    if (s.startsWith('data:') || s.startsWith('http://') || s.startsWith('https://')) return s;
    if (s.startsWith('assets/')) return s;
    if (s.toLowerCase().endsWith('.dds')) {
        const clean = s.replace(/^\/+/, '');
        return `assets/${clean.slice(0, -4)}.webp`;
    }
    return s;
}

function hydrateDdsImages(root = document) {
    if (!root) return;
    root.querySelectorAll('img[data-dds]').forEach(img => {
        const raw = img.getAttribute('data-dds');
        const url = resolveAssetUrl(raw);
        if (!url) {
            img.style.display = 'none';
            return;
        }
        img.loading = 'lazy';
        img.onerror = () => { img.style.display = 'none'; };
        if (img.getAttribute('src') !== url) {
            img.src = url;
        }
        img.style.display = '';
    });
}

function getIconPath(name) {
    if (!timelineData || !timelineData.icons || !name) return "";
    return timelineData.icons[name] || timelineData.icons[String(name).toLowerCase()] || "";
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function safeFilenamePart(str) {
    return String(str || 'export').replace(/[^a-zA-Z0-9_\-.]+/g, '_').replace(/^_+|_+$/g, '') || 'export';
}

function formatNum(num) {
    return Number(num || 0).toLocaleString('en-US', { maximumFractionDigits: 1 });
}

function formatCompact(num) {
    const n = Number(num || 0);
    const abs = Math.abs(n);
    if (abs >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
    return formatNum(n);
}

function formatNet(num) {
    const n = Number(num || 0);
    return (n > 0 ? "+" : "") + n.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

function dateToElapsedYears(dateStr, baseYear = 2200) {
    if (!dateStr) return 0;
    const parts = dateStr.split('.').map(Number);
    const y = parts[0] || baseYear;
    const m = (parts[1] || 1) - 1;
    const d = (parts[2] || 1) - 1;
    return Math.max(0, (y - baseYear) + (m / 12) + (d / 360));
}

function dateToExactYearInt(dateStr, baseYear = 2200) {
    if (!dateStr) return 0;
    const y = parseInt(String(dateStr).split('.')[0], 10);
    if (Number.isNaN(y)) return 0;
    return Math.max(0, y - baseYear);
}

function showToast(msg) {
    const el = document.getElementById('toast-banner');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// --- ARCHIVE LANDING PAGE & PLAYER DIRECTORY ---
async function loadArchiveManifest() {
    const grid = document.getElementById('match-grid');
    try {
        const [mRes, pRes] = await Promise.all([
            fetch('data/matches.json', { cache: 'no-cache' }),
            fetch('data/players.json', { cache: 'no-cache' }).catch(() => null)
        ]);
        if (!mRes.ok) throw new Error(`HTTP ${mRes.status}`);
        archiveManifest = await mRes.json();
        if (pRes && pRes.ok) {
            playersDirectory = await pRes.json();
        }
        updateArchiveSummaryStats();
        renderMatchArchive();
        renderPlayersDirectory();

        // Check URL query for deep-linked match
        const params = new URLSearchParams(window.location.search);
        const matchId = params.get('match');
        if (matchId) {
            const found = (archiveManifest.matches || []).find(m => m.id === matchId);
            if (found) {
                openMatch(found, params, false);
            }
        }
    } catch (err) {
        if (grid) {
            grid.innerHTML = `<div class="archive-empty">
                <strong style="color:#fb7185;">Could not load match archive (data/matches.json).</strong><br>
                <span style="font-size:0.9em;">If opening locally, serve this folder via HTTP (e.g. <code>python -m http.server 8080</code>).</span>
            </div>`;
        }
    }
}

function updateArchiveSummaryStats() {
    const matches = (archiveManifest?.matches || []).filter(m => !m.hidden);
    const uniquePlayers = new Set();
    let latestDate = '—';
    matches.forEach(m => {
        (m.players || []).forEach(p => uniquePlayers.add(p));
        if (m.published_date && (latestDate === '—' || m.published_date > latestDate)) {
            latestDate = m.published_date;
        }
    });
    const mc = document.getElementById('stat-match-count');
    const pc = document.getElementById('stat-player-count');
    const ld = document.getElementById('stat-latest-date');
    const mb = document.getElementById('landing-match-badge');
    const pb = document.getElementById('landing-player-badge');
    const totalPlayers = playersDirectory?.players?.length ?? uniquePlayers.size;
    if (mc) mc.textContent = String(matches.length);
    if (pc) pc.textContent = String(totalPlayers);
    if (ld) ld.textContent = latestDate;
    if (mb) mb.textContent = String(matches.length);
    if (pb) pb.textContent = String(totalPlayers);
}

function switchLandingTab(tab) {
    const isPlayers = tab === 'players';
    document.getElementById('landing-matches-pane').style.display = isPlayers ? 'none' : 'block';
    document.getElementById('landing-players-pane').style.display = isPlayers ? 'block' : 'none';
    const mBtn = document.getElementById('landing-tab-matches');
    const pBtn = document.getElementById('landing-tab-players');
    if (mBtn) {
        mBtn.classList.toggle('active', !isPlayers);
        mBtn.setAttribute('aria-selected', String(!isPlayers));
    }
    if (pBtn) {
        pBtn.classList.toggle('active', isPlayers);
        pBtn.setAttribute('aria-selected', String(isPlayers));
    }
    if (isPlayers) renderPlayersDirectory();
}

function renderPlayersDirectory() {
    const grid = document.getElementById('player-dir-grid');
    if (!grid) return;
    const allPlayers = playersDirectory?.players || [];
    if (allPlayers.length === 0) {
        grid.innerHTML = `<div class="archive-empty">No player directory data available yet. Run Publish Matches to generate <code>data/players.json</code>.</div>`;
        return;
    }

    const query = (document.getElementById('player-dir-search')?.value || '').trim().toLowerCase();
    const sortBy = document.getElementById('player-dir-sort')?.value || 'matches';

    let list = allPlayers.slice();
    if (query) {
        list = list.filter(p => {
            const recent = p.most_recent_empire || {};
            const hay = [
                p.name,
                recent.origin,
                recent.empire_name,
                ...(recent.civics || []).map(c => c.name),
                ...(p.top_empires || []).flatMap(b => [b.origin, ...(b.civics || []).map(c => c.name)])
            ].join(' ').toLowerCase();
            return hay.includes(query);
        });
    }

    list.sort((a, b) => {
        if (sortBy === 'alpha') return a.name.localeCompare(b.name);
        return (b.match_count - a.match_count) || a.name.localeCompare(b.name);
    });

    const countEl = document.getElementById('player-dir-count');
    if (countEl) countEl.textContent = `${list.length} / ${allPlayers.length} players`;

    if (list.length === 0) {
        grid.innerHTML = `<div class="archive-empty">No players matching "${escapeHtml(query)}".</div>`;
        return;
    }

    grid.innerHTML = list.map(p => {
        const rec = p.most_recent_empire;
        const originImg = rec?.origin_icon
            ? `<img class="game-icon" src="${escapeHtml(resolveAssetUrl(rec.origin_icon))}" alt="" onerror="this.style.display='none'">`
            : '';
        const civicsHtml = (rec?.civics || []).map(c => {
            const cImg = c.icon ? `<img src="${escapeHtml(resolveAssetUrl(c.icon))}" alt="" onerror="this.style.display='none'">` : '';
            return `<span class="mini-chip">${cImg}${escapeHtml(c.name)}</span>`;
        }).join('');

        return `
            <article class="player-dir-card" onclick="openPlayerPreview('${escapeHtml(p.name.replace(/'/g, "\\'"))}')">
                <div class="player-dir-top">
                    <span class="player-dir-name">${escapeHtml(p.name)}</span>
                    <span class="player-dir-count">${p.match_count} ${p.match_count === 1 ? 'match' : 'matches'}</span>
                </div>
                ${rec ? `
                    <div class="player-dir-latest">
                        <div class="player-dir-origin">${originImg}<span>${escapeHtml(rec.origin)}</span></div>
                        ${civicsHtml ? `<div class="player-dir-civics">${civicsHtml}</div>` : ''}
                    </div>
                ` : ''}
                <div class="player-dir-foot">
                    <span>Last: ${escapeHtml(rec?.match_title || '—')}</span>
                    <span class="match-cta">Preview →</span>
                </div>
            </article>
        `;
    }).join('');
}

function openPlayerPreview(playerName) {
    const p = (playersDirectory?.players || []).find(x => x.name === playerName);
    if (!p) return;

    document.getElementById('player-modal-title').textContent = p.name;
    document.getElementById('player-modal-pills').innerHTML = `
        <span class="match-tag-pill">${p.match_count} ${p.match_count === 1 ? 'Match' : 'Matches'}</span>
        <span class="match-tag-pill gold">${p.survived_count} Alive at End</span>
    `;

    const renderCivicsChips = (civics) => (civics || []).map(c => {
        const cImg = c.icon ? `<img src="${escapeHtml(resolveAssetUrl(c.icon))}" alt="" onerror="this.style.display='none'">` : '';
        return `<span class="chip">${cImg}${escapeHtml(c.name)}</span>`;
    }).join('');

    const rec = p.most_recent_empire;
    const recOriginImg = rec?.origin_icon
        ? `<img src="${escapeHtml(resolveAssetUrl(rec.origin_icon))}" alt="" onerror="this.style.display='none'">`
        : '';

    const recHtml = rec ? `
        <div class="export-section">
            <div class="export-section-head">
                <span class="export-section-title">Most Recent Used Empire</span>
                <span class="muted-note">${escapeHtml(rec.match_title)} · ${escapeHtml(rec.played_date)}</span>
            </div>
            ${rec.empire_name ? `<div style="font-weight:700; color:var(--text-primary); font-size:0.98em;">${escapeHtml(rec.empire_name)}</div>` : ''}
            <div class="traits-box" style="margin-bottom:0;">
                <span class="chip origin-chip">${recOriginImg}${escapeHtml(rec.origin)}</span>
                ${rec.government ? `<span class="chip gov-chip">${escapeHtml(rec.government)}</span>` : ''}
                ${renderCivicsChips(rec.civics)}
            </div>
        </div>
    ` : '';

    const topHtml = (p.top_empires && p.top_empires.length > 0) ? `
        <div class="export-section">
            <div class="export-section-head">
                <span class="export-section-title">Top ${Math.min(3, p.top_empires.length)} Most Used Empires</span>
                <span class="muted-note">Grouped by starting Origin &amp; Civics</span>
            </div>
            <div class="top-builds-grid">
                ${p.top_empires.map((b, idx) => {
                    const oImg = b.origin_icon ? `<img src="${escapeHtml(resolveAssetUrl(b.origin_icon))}" alt="" onerror="this.style.display='none'">` : '';
                    const cMini = (b.civics || []).map(c => {
                        const cImg = c.icon ? `<img src="${escapeHtml(resolveAssetUrl(c.icon))}" alt="" onerror="this.style.display='none'">` : '';
                        return `<span class="mini-chip">${cImg}${escapeHtml(c.name)}</span>`;
                    }).join('');
                    return `
                        <div class="top-build-card">
                            <div class="top-build-head">
                                <span style="font-family:var(--font-mono); font-weight:700; color:var(--text-muted);">#${idx + 1}</span>
                                <span class="build-count-badge">${b.count}× played</span>
                            </div>
                            <div class="player-dir-origin">${oImg}<span>${escapeHtml(b.origin)}</span></div>
                            <div class="player-dir-civics">${cMini || '<span class="muted-note">No civics</span>'}</div>
                        </div>
                    `;
                }).join('')}
            </div>
        </div>
    ` : '';

    const matchesHtml = (p.matches || []).map(mm => {
        const oImg = mm.origin_icon ? `<img src="${escapeHtml(resolveAssetUrl(mm.origin_icon))}" alt="" onerror="this.style.display='none'">` : '';
        const cMini = (mm.civics || []).map(c => {
            const cImg = c.icon ? `<img src="${escapeHtml(resolveAssetUrl(c.icon))}" alt="" onerror="this.style.display='none'">` : '';
            return `<span class="mini-chip">${cImg}${escapeHtml(c.name)}</span>`;
        }).join('');
        const statusBadge = mm.alive
            ? `<span style="color:var(--emerald); font-weight:700;">Alive</span>`
            : `<span style="color:var(--rose); font-weight:700;">Eliminated</span>`;
        return `
            <div class="player-match-item" onclick="openPlayerInMatch('${escapeHtml(mm.match_id)}', '${escapeHtml(mm.pid)}')" title="Open ${escapeHtml(p.name)} in ${escapeHtml(mm.match_title)}">
                <div class="player-match-left">
                    <div class="player-match-title-row">
                        <span class="player-match-title">${escapeHtml(mm.match_title)}</span>
                        <span class="muted-note">${escapeHtml(mm.played_date)}</span>
                        ${statusBadge}
                    </div>
                    <div class="player-dir-origin" style="font-size:0.84em;">
                        ${oImg}<span>${escapeHtml(mm.origin)}</span>
                        ${mm.empire_name ? `<span style="color:var(--text-muted); font-weight:400;">· ${escapeHtml(mm.empire_name)}</span>` : ''}
                    </div>
                    ${cMini ? `<div class="player-dir-civics">${cMini}</div>` : ''}
                </div>
                <div class="player-match-right">
                    <span style="color:var(--rose);">⚔ ${formatCompact(mm.military_power)}</span>
                    <span style="color:var(--gold);">⚙ ${formatCompact(mm.economy_power)}</span>
                    <span style="color:var(--cyan);">🔬 ${formatCompact(mm.tech_power)}</span>
                </div>
            </div>
        `;
    }).join('');

    document.getElementById('player-modal-body').innerHTML = `
        ${recHtml}
        ${topHtml}
        <div class="export-section">
            <div class="export-section-head">
                <span class="export-section-title">Match History (${(p.matches || []).length})</span>
                <span class="muted-note">Click any match to inspect this empire</span>
            </div>
            <div class="player-match-scroll">${matchesHtml}</div>
        </div>
    `;

    document.getElementById('player-modal').style.display = 'flex';
}

function closePlayerModal() {
    const modal = document.getElementById('player-modal');
    if (modal) modal.style.display = 'none';
}

function openPlayerInMatch(matchId, pid) {
    closePlayerModal();
    if (!archiveManifest) return;
    const found = (archiveManifest.matches || []).find(m => m.id === matchId);
    if (!found) return;
    const params = new URLSearchParams();
    params.set('match', matchId);
    params.set('view', 'empire');
    params.set('player', pid);
    openMatch(found, params, true);
}

function renderMatchArchive() {
    const grid = document.getElementById('match-grid');
    if (!grid || !archiveManifest) return;

    const query = (document.getElementById('archive-search')?.value || '').trim().toLowerCase();

    let list = (archiveManifest.matches || []).filter(m => !m.hidden);
    if (query) {
        list = list.filter(m => {
            const hay = [
                m.title, m.subtitle, m.tag, m.published_date,
                ...(m.players || [])
            ].join(' ').toLowerCase();
            return hay.includes(query);
        });
    }

    // Default order: most recently played -> oldest
    list = list.slice().sort((a, b) => {
        const dCmp = String(b.published_date || '').localeCompare(String(a.published_date || ''));
        if (dCmp !== 0) return dCmp;
        return (a.order ?? 9999) - (b.order ?? 9999);
    });

    if (list.length === 0) {
        grid.innerHTML = `<div class="archive-empty">No archived Colosseum matches match "${escapeHtml(query)}".</div>`;
        return;
    }

    grid.innerHTML = list.map(m => {
        const tagText = m.tag || 'Colosseum Match';
        const isMmm = tagText.toLowerCase().includes('montu') || (m.title || '').toLowerCase().startsWith('mmm');
        const tagClass = m.featured ? 'match-tag-pill gold' : (isMmm ? 'match-tag-pill mmm' : 'match-tag-pill');
        const podiumRows = (m.top_players || []).map((tp, idx) => {
            const rankNum = idx + 1;
            const iconUrl = resolveAssetUrl(tp.origin_icon);
            const iconHtml = iconUrl ? `<img class="game-icon" src="${escapeHtml(iconUrl)}" alt="" onerror="this.style.display='none'">` : '';
            return `
                <div class="podium-row">
                    <div class="podium-left">
                        <span class="podium-rank r${rankNum}">#${rankNum}</span>
                        ${iconHtml}
                        <span class="podium-name">${escapeHtml(tp.name)}</span>
                    </div>
                    <span class="podium-stats">⚔ ${formatCompact(tp.military_power)} · ⚙ ${formatCompact(tp.economy_power)}</span>
                </div>
            `;
        }).join('');

        return `
            <article class="match-card${m.featured ? ' featured' : ''}" onclick="openMatchById('${escapeHtml(m.id)}')">
                <div class="match-card-top">
                    <div class="match-tags">
                        <span class="${tagClass}">${escapeHtml(tagText)}</span>
                    </div>
                    <span class="match-pub-date">${escapeHtml(m.published_date || '')}</span>
                </div>

                <div>
                    <h3 class="match-card-title">${escapeHtml(m.title)}</h3>
                    ${m.subtitle ? `<p class="match-card-sub">${escapeHtml(m.subtitle)}</p>` : ''}
                </div>

                <div class="match-meta-strip">
                    <div class="match-meta-cell">
                        <div class="match-meta-lbl">Timeline Span</div>
                        <div class="match-meta-val">${escapeHtml(m.start_date)} → ${escapeHtml(m.end_date)}</div>
                    </div>
                    <div class="match-meta-cell">
                        <div class="match-meta-lbl">Empires</div>
                        <div class="match-meta-val">${m.active_count} / ${m.player_count} alive</div>
                    </div>
                </div>

                ${podiumRows ? `
                    <div class="match-podium">
                        <div class="match-podium-head">Final Fleet Standings (${m.duration_years} yrs)</div>
                        ${podiumRows}
                    </div>
                ` : ''}

                <div class="match-card-footer">
                    <span>${m.snapshot_count || 0} snapshots · ${m.ideology_count || 0} ideologies</span>
                    <span class="match-cta">Inspect Match →</span>
                </div>
            </article>
        `;
    }).join('');
}

function openMatchById(matchId) {
    if (!archiveManifest) return;
    const found = (archiveManifest.matches || []).find(m => m.id === matchId);
    if (found) openMatch(found, null, true);
}

async function fetchMatchJson(url) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

    if (!isGzip) {
        const text = new TextDecoder('utf-8').decode(bytes);
        return JSON.parse(text);
    }

    if (typeof DecompressionStream === 'undefined') {
        throw new Error('This browser does not support DecompressionStream for compressed match files.');
    }

    const ds = new DecompressionStream('gzip');
    const decompressedStream = new Blob([bytes]).stream().pipeThrough(ds);
    const text = await new Response(decompressedStream).text();
    return JSON.parse(text);
}

async function openMatch(matchMeta, urlParams = null, pushUrl = true) {
    stopTimelinePlayback();
    currentMatchMeta = matchMeta;
    const overlay = document.getElementById('match-loading-overlay');
    const loadTitle = document.getElementById('loading-match-title');
    if (loadTitle) loadTitle.textContent = `Loading ${matchMeta.title}...`;
    if (overlay) overlay.style.display = 'flex';

    try {
        const data = await fetchMatchJson(matchMeta.file);
        loadMatchPayload(data, matchMeta.title, matchMeta.id, urlParams, pushUrl);
    } catch (err) {
        alert(`Failed to load match "${matchMeta.title}": ${err.message}`);
    } finally {
        if (overlay) overlay.style.display = 'none';
    }
}

function populateHeaderMatchSwitcher(activeMatchId) {
    const sel = document.getElementById('header-match-select');
    if (!sel) return;
    const matches = (archiveManifest?.matches || [])
        .filter(m => !m.hidden)
        .slice()
        .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999));

    if (matches.length === 0) {
        sel.style.display = 'none';
        return;
    }
    sel.style.display = '';
    sel.innerHTML = matches.map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.title)}</option>`).join('');
    if (activeMatchId && matches.some(m => m.id === activeMatchId)) {
        sel.value = activeMatchId;
    } else if (!activeMatchId) {
        sel.insertAdjacentHTML('afterbegin', `<option value="" selected>${escapeHtml(currentMatchMeta?.title || 'Local Preview')}</option>`);
    }
}

function switchMatchFromHeader(matchId) {
    if (!matchId || (currentMatchMeta && currentMatchMeta.id === matchId)) return;
    openMatchById(matchId);
}

function loadMatchPayload(data, displayTitle, matchId, urlParams = null, pushUrl = true) {
    timelineData = data;
    vtSelectedKey = null;
    chartHoverIdx = -1;
    closedFleetNames.clear();

    document.getElementById('landing-view').style.display = 'none';
    document.getElementById('dashboard-view').style.display = 'flex';
    document.getElementById('header-actions').style.display = 'flex';
    document.getElementById('brand-home-trigger').classList.add('clickable');
    document.title = `${displayTitle} — Stellaris Colosseum`;
    document.getElementById('app-title').textContent = displayTitle;
    populateHeaderMatchSwitcher(matchId);

    if (pushUrl && matchId) {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set('match', matchId);
        if (urlParams && urlParams.get('view')) nextUrl.searchParams.set('view', urlParams.get('view'));
        else nextUrl.searchParams.delete('view');
        if (urlParams && urlParams.get('player')) nextUrl.searchParams.set('player', urlParams.get('player'));
        else nextUrl.searchParams.delete('player');
        window.history.pushState({ matchId }, '', nextUrl.toString());
    }

    if (data.galaxy_map) {
        GalaxySpawnMap.load(data.galaxy_map);
    }

    initializeDashboard();

    const reqPlayer = urlParams ? urlParams.get('player') : null;
    const reqView = urlParams ? urlParams.get('view') : null;
    if (reqPlayer && timelineData.players && timelineData.players[reqPlayer]) {
        document.getElementById('player-select').value = reqPlayer;
    }

    const btnMap = {
        roster: 'nav-roster-btn',
        empire: 'nav-empire-btn',
        leaderboard: 'nav-lb-btn',
        alerts: 'nav-notif-btn',
        ideologies: 'nav-ideo-btn',
        map: 'nav-map-btn'
    };
    const effectiveView = reqView || (reqPlayer ? 'empire' : 'roster');
    const targetBtn = document.getElementById(btnMap[effectiveView]) || document.getElementById('nav-roster-btn');
    const viewId = effectiveView === 'alerts' ? 'view-notifications' : `view-${effectiveView}`;
    if (targetBtn && document.getElementById(viewId)) {
        switchMainView(viewId, targetBtn);
    }

    hydrateDdsImages();
    window.scrollTo(0, 0);
}

function returnToArchive(pushUrl = true) {
    stopTimelinePlayback();
    timelineData = null;
    currentMatchMeta = null;

    document.getElementById('dashboard-view').style.display = 'none';
    document.getElementById('header-actions').style.display = 'none';
    document.getElementById('landing-view').style.display = 'flex';
    document.getElementById('brand-home-trigger').classList.remove('clickable');
    document.title = 'Stellaris Colosseum — Timeline Archive';
    document.getElementById('app-title').textContent = 'Colosseum Timeline Inspector';

    if (pushUrl) {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.delete('match');
        nextUrl.searchParams.delete('view');
        nextUrl.searchParams.delete('player');
        window.history.pushState({}, '', nextUrl.toString());
    }
}

function goHomeIfInMatch() {
    if (timelineData) returnToArchive(true);
}

window.addEventListener('popstate', () => {
    const params = new URLSearchParams(window.location.search);
    const matchId = params.get('match');
    if (!matchId) {
        if (timelineData) returnToArchive(false);
    } else if (archiveManifest && (!currentMatchMeta || currentMatchMeta.id !== matchId)) {
        const found = (archiveManifest.matches || []).find(m => m.id === matchId);
        if (found) openMatch(found, params, false);
    }
});

function copyMatchLink() {
    const url = new URL(window.location.href);
    if (currentMatchMeta && currentMatchMeta.id) {
        url.searchParams.set('match', currentMatchMeta.id);
    }
    const activeView = document.querySelector('.main-view.active')?.id || '';
    const viewKey = activeView.replace('view-', '').replace('notifications', 'alerts');
    if (viewKey && viewKey !== 'roster') url.searchParams.set('view', viewKey);
    else url.searchParams.delete('view');

    const pid = document.getElementById('player-select')?.value;
    if (pid && viewKey === 'empire') url.searchParams.set('player', pid);
    else url.searchParams.delete('player');

    navigator.clipboard.writeText(url.toString())
        .then(() => showToast('Match link copied to clipboard'))
        .catch(() => showToast('Copy URL from your browser address bar'));
}

// --- TIMELINE STEPPER & PLAYBACK ---
function stepTimelineTo(target) {
    const slider = document.getElementById('timeline-slider');
    if (!slider || !globalDates.length) return;
    stopTimelinePlayback();
    slider.value = target === 'start' ? 0 : globalDates.length - 1;
    updateView(false);
}

function stepTimelineYears(deltaYears) {
    const slider = document.getElementById('timeline-slider');
    if (!slider || !globalDates.length) return;
    stopTimelinePlayback();
    const curIdx = parseInt(slider.value, 10) || 0;
    const baseYear = parseInt(globalDates[0].split('.')[0], 10) || 2200;
    const curElapsed = dateToElapsedYears(globalDates[curIdx], baseYear);
    const targetElapsed = Math.max(0, curElapsed + deltaYears);

    let bestIdx = curIdx;
    let bestDiff = Infinity;
    for (let i = 0; i < globalDates.length; i++) {
        const diff = Math.abs(dateToElapsedYears(globalDates[i], baseYear) - targetElapsed);
        if (diff < bestDiff) {
            bestDiff = diff;
            bestIdx = i;
        }
    }
    if (bestIdx === curIdx) {
        bestIdx = Math.max(0, Math.min(globalDates.length - 1, curIdx + (deltaYears > 0 ? 1 : -1)));
    }
    slider.value = bestIdx;
    updateView(false);
}

function stopTimelinePlayback() {
    if (playTimer) {
        clearInterval(playTimer);
        playTimer = null;
    }
    const btn = document.getElementById('btn-play-timeline');
    if (btn) {
        btn.textContent = '▶ Play';
        btn.classList.remove('playing');
    }
}

function toggleTimelinePlayback() {
    if (playTimer) {
        stopTimelinePlayback();
        return;
    }
    const slider = document.getElementById('timeline-slider');
    if (!slider || globalDates.length < 2) return;
    if (parseInt(slider.value, 10) >= globalDates.length - 1) {
        slider.value = 0;
        updateView(false);
    }
    const btn = document.getElementById('btn-play-timeline');
    if (btn) {
        btn.textContent = '⏸ Pause';
        btn.classList.add('playing');
    }
    playTimer = setInterval(() => {
        const cur = parseInt(slider.value, 10);
        if (cur >= globalDates.length - 1) {
            stopTimelinePlayback();
            return;
        }
        slider.value = cur + 1;
        updateView(true);
    }, 320);
}

// --- EVENT FORMATTING & ICONS ---
function formatEventLabel(ev) {
    if (ev.type === "TECH") return { text: ev.item, cls: `item-tech-${ev.area || 'physics'}` };
    if (ev.type === "MEGASTRUCTURE_BUILT") return { text: `Megastructure Built: ${ev.item}`, cls: "item-mega" };
    if (ev.type === "MEGASTRUCTURE_STAGE") return { text: `Megastructure Upgraded: ${ev.item}`, cls: "item-mega" };
    if (ev.type === "MEGASTRUCTURE_UPGRADING") return { text: `Queued Upgrade: ${ev.item}`, cls: "item-mega-upg" };
    if (ev.type === "MEGASTRUCTURE_OVERCLOCK") return { text: ev.item, cls: "item-mega" };
    if (ev.type === "MEGASTRUCTURE_CLAIMED") return { text: ev.item, cls: "item-mega-upg" };
    if (ev.type === "MEGASTRUCTURE_CAPTURED") return { text: ev.item, cls: "item-conquest" };
    if (ev.type === "MEGASTRUCTURE_LOST") return { text: ev.item, cls: "item-loss" };
    if (ev.type === "BLOCKER_REMOVED") return { text: `Cleared Blocker: ${ev.item}`, cls: "item-blocker" };
    if (ev.type === "EDICT_ACTIVATED") return { text: `Edict Activated: ${ev.item}`, cls: "item-edict" };
    if (ev.type === "EDICT_REMOVED") return { text: `Edict Deactivated: ${ev.item}`, cls: "item-edict-off" };
    if (ev.type === "POLICY_CHANGED") return { text: `Policy: ${ev.item}`, cls: "item-policy" };
    if (ev.type === "WAR_STARTED" || ev.type === "WAR_JOINED" || ev.type === "WAR_ENDED") return { text: ev.item, cls: "item-war" };
    if (ev.type === "FEDERATION_FORMED" || ev.type === "FEDERATION_JOINED" || ev.type === "FEDERATION_LEFT" || ev.type === "FEDERATION_DISBANDED") {
        return { text: ev.item, cls: "item-fed" };
    }
    if (ev.type === "DEFENSIVE_PACT_FORMED" || ev.type === "DEFENSIVE_PACT_BROKEN" || ev.type === "NAP_FORMED" || ev.type === "NAP_BROKEN") {
        return { text: ev.item, cls: "item-pact" };
    }
    if (ev.type === "COLONIZED") return { text: "Colonized / Settled", cls: "item-conquest" };
    if (ev.type === "TAKEN") return { text: `Conquered from ${ev.item}`, cls: "item-conquest" };
    if (ev.type === "LOST") return { text: `Lost to ${ev.item}`, cls: "item-loss" };
    if (ev.type === "TRADITION") return { text: `Tradition: ${ev.item}`, cls: "item-tradition" };
    if (ev.type === "ASCENSION_PERK") return { text: `Ascension Perk: ${ev.item}`, cls: "item-perk" };
    if (ev.type === "AGENDA_SELECTED") return { text: `Agenda Selected: ${ev.item}`, cls: "item-agenda" };
    if (ev.type === "AGENDA_LAUNCHED") return { text: `Agenda Launched: ${ev.item}`, cls: "item-agenda" };
    if (ev.type === "CIVICS_CHANGED") return { text: `Civics Reformed: ${ev.item}`, cls: "item-gov" };
    if (ev.type === "ETHICS_CHANGED") return { text: `Ethics Shifted: ${ev.item}`, cls: "item-gov" };
    if (ev.type === "IDEOLOGY_ADOPTED" || ev.type === "IDEOLOGY_LEADER" || ev.type === "IDEOLOGY_TENET") return { text: ev.item, cls: "item-ideology" };
    if (ev.type === "IDEOLOGY_ABANDONED") return { text: ev.item, cls: "item-edict-off" };
    if (ev.type === "GOV_CHANGED") return { text: `Government Reformed: ${ev.item}`, cls: "item-gov" };
    return { text: `Built: ${ev.item}`, cls: "item-build" };
}

function resolveEventIcon(ev) {
    if (ev) {
        if (ev.icon) return ev.icon;
        if (ev.key) {
            const byKey = getIconPath(ev.key) || getIconPath(ev.key.toLowerCase());
            if (byKey) return byKey;
        }
        if (ev.item) {
            const byItem = getIconPath(ev.item);
            if (byItem) return byItem;
        }
        if (ev.type === "TECH") return `/gfx/interface/icons/resources/${ev.area || 'physics'}_research.dds`;
        if (MEGA_EVENT_TYPES.has(ev.type)) return "/gfx/interface/icons/planet.dds";
        if (ev.type === "BLOCKER_REMOVED") return "/gfx/interface/icons/planet.dds";
        if (ev.type === "EDICT_ACTIVATED" || ev.type === "EDICT_REMOVED") return "/gfx/interface/icons/menu_icon_edicts.dds";
        if (ev.type === "POLICY_CHANGED") return "/gfx/interface/icons/menu_icon_policies.dds";
        if (ev.type === "WAR_STARTED" || ev.type === "WAR_JOINED") return "/gfx/interface/icons/diplomacy/diplomacy_war.dds";
        if (ev.type === "WAR_ENDED") return "/gfx/interface/icons/diplomacy/diplomacy_truce.dds";
        if (ev.type === "FEDERATION_FORMED" || ev.type === "FEDERATION_JOINED" || ev.type === "FEDERATION_LEFT" || ev.type === "FEDERATION_DISBANDED") {
            return "/gfx/interface/icons/diplomacy/diplomacy_federation.dds";
        }
        if (ev.type === "DEFENSIVE_PACT_FORMED" || ev.type === "DEFENSIVE_PACT_BROKEN") {
            return "/gfx/interface/icons/diplomacy/diplomacy_defensive_pact.dds";
        }
        if (ev.type === "NAP_FORMED" || ev.type === "NAP_BROKEN") {
            return "/gfx/interface/icons/diplomacy/diplomacy_non_aggression_pact.dds";
        }
        if (ev.type === "COLONIZED") return "/gfx/interface/icons/icon_colony_ship.dds";
        if (ev.type === "TAKEN") return "/gfx/interface/icons/occupation_flag.dds";
        if (ev.type === "LOST") return "/gfx/interface/icons/planet_invasion.dds";
        if (ev.type === "TRADITION") return "/gfx/interface/icons/menu_icon_traditions.dds";
        if (ev.type === "ASCENSION_PERK") return "/gfx/interface/icons/navbar_icons_traditions.dds";
        if (ev.type === "AGENDA_SELECTED" || ev.type === "AGENDA_LAUNCHED") return "/gfx/interface/council_view/icon_agenda.dds";
        if (ev.type === "IDEOLOGY_ADOPTED" || ev.type === "IDEOLOGY_LEADER" || ev.type === "IDEOLOGY_ABANDONED") return "/gfx/interface/ideologies/ideology.dds";
        if (ev.type === "IDEOLOGY_TENET") return "/gfx/interface/icons/tenets/tenet_unknown.dds";
        if (ev.type === "ETHICS_CHANGED") return "/gfx/interface/council_view/icon_ethics.dds";
        if (ev.type === "GOV_CHANGED" || ev.type === "CIVICS_CHANGED") return "/gfx/interface/icons/gamesetup_gov_sel.dds";
        if (ev.type === "BUILD") {
            const rawKey = (ev.key || "").toLowerCase();
            const itemLow = (ev.item || "").toLowerCase();
            if (rawKey.startsWith("district_") || itemLow.includes("district")) {
                return "/gfx/interface/icons/district.dds";
            }
            return "/gfx/interface/icons/building_icon.dds";
        }
    }
    return "/gfx/interface/icons/building_icon.dds";
}

// --- MATCH ALERTS TAB ---
function notifMatchesCasterFilters(n) {
    if (notifFirstsOnly && !n.is_first) return false;
    if (notifMajorOnly && n.color !== 'red') return false;

    if (n.type === 'ECON_MILESTONE') {
        if (n.is_first) return !hiddenNotifCats.has('firsts');
        return !hiddenNotifCats.has('milestones') && !hiddenNotifCats.has('firsts');
    }
    if (n.type === 'TECH_UNLOCKED') {
        if (n.is_first) return !hiddenNotifCats.has('tech') || !hiddenNotifCats.has('firsts');
        return !hiddenNotifCats.has('tech');
    }
    if (n.type === 'DEFICIT') {
        return !hiddenNotifCats.has('deficits');
    }
    const cat = (n.category || 'diplomacy').toLowerCase();
    return !hiddenNotifCats.has(cat);
}

function saveNotifFilterPrefs() {
    try {
        localStorage.setItem('colosseum_hidden_notif_cats', JSON.stringify(Array.from(hiddenNotifCats)));
    } catch (_) {}
}

function syncNotifFilterButtons() {
    const allBtn = document.getElementById('btn-notif-all');
    if (allBtn) {
        allBtn.classList.toggle('active', hiddenNotifCats.size === 0 && !notifMajorOnly);
    }
    const majorBtn = document.getElementById('btn-notif-major');
    if (majorBtn) {
        majorBtn.classList.toggle('active', notifMajorOnly);
        majorBtn.setAttribute('aria-pressed', String(notifMajorOnly));
    }
    document.querySelectorAll('#notif-cat-filters .notif-cat-btn').forEach(btn => {
        const cat = btn.dataset.cat;
        const isShown = !hiddenNotifCats.has(cat);
        btn.classList.toggle('active', isShown);
        btn.classList.toggle('filtered-out', !isShown);
        btn.setAttribute('aria-pressed', String(isShown));
    });
}

function resetNotifFilters() {
    hiddenNotifCats.clear();
    notifMajorOnly = false;
    saveNotifFilterPrefs();
    syncNotifFilterButtons();
    renderNotifications();
    updateNotifBadge(globalDates[parseInt(document.getElementById('timeline-slider').value, 10)] || '');
}

function toggleNotifMajorOnly() {
    notifMajorOnly = !notifMajorOnly;
    syncNotifFilterButtons();
    renderNotifications();
    updateNotifBadge(globalDates[parseInt(document.getElementById('timeline-slider').value, 10)] || '');
}

function toggleNotifCategory(cat, ev) {
    if (ev && ev.shiftKey) {
        soloNotifCategory(cat, ev);
        return;
    }
    const currentlyHidden = hiddenNotifCats.has(cat);
    if (currentlyHidden) {
        hiddenNotifCats.delete(cat);
        if (cat === 'milestones') hiddenNotifCats.delete('firsts');
    } else {
        hiddenNotifCats.add(cat);
        if (cat === 'firsts') hiddenNotifCats.add('milestones');
    }
    saveNotifFilterPrefs();
    syncNotifFilterButtons();
    renderNotifications();
    updateNotifBadge(globalDates[parseInt(document.getElementById('timeline-slider').value, 10)] || '');
}

function soloNotifCategory(cat, ev) {
    if (ev) ev.preventDefault();
    const soloSet = (cat === 'milestones') ? new Set(['firsts', 'milestones']) : new Set([cat]);
    const isAlreadySolo =
        Array.from(soloSet).every(c => !hiddenNotifCats.has(c)) &&
        hiddenNotifCats.size === ALL_NOTIF_CATS.length - soloSet.size;
    hiddenNotifCats.clear();
    if (!isAlreadySolo) {
        ALL_NOTIF_CATS.forEach(c => { if (!soloSet.has(c)) hiddenNotifCats.add(c); });
    }
    saveNotifFilterPrefs();
    syncNotifFilterButtons();
    renderNotifications();
    updateNotifBadge(globalDates[parseInt(document.getElementById('timeline-slider').value, 10)] || '');
}

function toggleNotifFirsts(btn) {
    notifFirstsOnly = !notifFirstsOnly;
    if (notifFirstsOnly && hiddenNotifCats.has('firsts')) {
        hiddenNotifCats.delete('firsts');
        saveNotifFilterPrefs();
        syncNotifFilterButtons();
    }
    btn.classList.toggle('active', notifFirstsOnly);
    btn.setAttribute('aria-pressed', String(notifFirstsOnly));
    renderNotifications();
    updateNotifBadge(globalDates[parseInt(document.getElementById('timeline-slider').value, 10)] || '');
}

function toggleNotifOrder(btn) {
    notifNewestFirst = !notifNewestFirst;
    btn.classList.toggle('active', notifNewestFirst);
    btn.textContent = notifNewestFirst ? 'Newest First' : 'Oldest First';
    renderNotifications();
}

function updateNotifBadge(currentDate) {
    const badge = document.getElementById('notif-nav-badge');
    if (!badge || !timelineData) return;
    const visibleCount = (timelineData.notifications || [])
        .filter(n => (!currentDate || n.date <= currentDate) && notifMatchesCasterFilters(n)).length;
    badge.textContent = String(visibleCount);
}

function renderNotifications() {
    const feed = document.getElementById('notif-feed');
    if (!feed || !timelineData) return;

    const slider = document.getElementById('timeline-slider');
    const currentDate = globalDates[parseInt(slider.value, 10)] || '';
    const query = (document.getElementById('notif-search')?.value || '').trim().toLowerCase();

    const allAtDate = (timelineData.notifications || []).filter(n => !currentDate || n.date <= currentDate);
    let filtered = allAtDate.filter(n => {
        if (!notifMatchesCasterFilters(n)) return false;
        if (query) {
            const hay = `${n.title} ${n.message} ${n.date}`.toLowerCase();
            if (!hay.includes(query)) return false;
        }
        return true;
    });

    if (notifNewestFirst) {
        filtered = filtered.slice().reverse();
    }

    const countLbl = document.getElementById('notif-count-label');
    if (countLbl) {
        const hiddenNote = hiddenNotifCats.size > 0 ? ` (${hiddenNotifCats.size} hidden)` : '';
        countLbl.textContent = `${filtered.length} / ${allAtDate.length} alerts${hiddenNote}`;
    }

    if (filtered.length === 0) {
        feed.innerHTML = `<div style="padding:36px; text-align:center; color:var(--text-muted);">
            No alerts matching your active filters up to ${escapeHtml(currentDate || 'this date')}.
        </div>`;
        return;
    }

    feed.innerHTML = filtered.map(n => {
        const colorClass = `notif-color-${n.color || 'blue'}`;
        const iconPath = n.icon || '/gfx/interface/icons/research_icon.dds';
        const firstTag = n.is_first ? `<span class="notif-first-tag">★ Galaxy First</span>` : '';
        const playerBtns = (n.players || [])
            .filter(pid => timelineData.players && timelineData.players[pid])
            .slice(0, 4)
            .map(pid => {
                const pname = timelineData.players[pid].name;
                return `<button class="notif-player-btn" onclick="jumpToPlayer('${escapeHtml(pid)}')" title="Inspect ${escapeHtml(pname)}">${escapeHtml(pname)}</button>`;
            }).join('');

        return `
            <div class="notif-card ${colorClass}">
                <div class="notif-icon-wrap">
                    <img data-dds="${escapeHtml(iconPath)}" alt="">
                </div>
                <div class="notif-body">
                    <div class="notif-head">
                        <span class="notif-date">[${escapeHtml(n.date)}]</span>
                        <span class="notif-title">${escapeHtml(n.title)}</span>
                        ${firstTag}
                    </div>
                    <div class="notif-msg">${escapeHtml(n.message)}</div>
                </div>
                ${playerBtns ? `<div class="notif-players">${playerBtns}</div>` : ''}
            </div>
        `;
    }).join('');

    hydrateDdsImages(feed);
}

syncNotifFilterButtons();

// --- POWER CURVES CHART (CANVAS) ---
function setChartMode(mode, btn) {
    chartMode = mode;
    document.querySelectorAll('#power-chart-controls .filter-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    const player = timelineData?.players?.[document.getElementById('player-select').value];
    const currentDate = globalDates[parseInt(document.getElementById('timeline-slider').value, 10)] || '';
    if (player) renderPowerChart(player, currentDate);
}

function renderPowerChart(player, currentDate, fallbackRect = null, minDate = '') {
    const canvas = document.getElementById('power-chart-canvas');
    const legendEl = document.getElementById('power-chart-legend');
    const hoverEl = document.getElementById('power-chart-hover');
    if (!canvas || !player) return;

    const hist = (player.stats_history || []).filter(s => (!minDate || s.date >= minDate) && (!currentDate || s.date <= currentDate));
    if (hist.length === 0) {
        if (hoverEl) hoverEl.innerHTML = `<span class="muted-note">No historical snapshots in this date range.</span>`;
        return;
    }

    const isNorm = chartMode === 'normalized';
    const seriesDefs = chartMode === 'income'
        ? [
            { label: 'Alloys / mo', color: '#fb7185', get: s => Number(s.resources?.alloys?.balance || 0) },
            { label: 'Research / mo', color: '#38bdf8', get: s => Number(s.resources?.physics_research?.balance || 0) + Number(s.resources?.society_research?.balance || 0) + Number(s.resources?.engineering_research?.balance || 0) },
            { label: 'Unity / mo', color: '#2dd4bf', get: s => Number(s.resources?.unity?.balance || 0) },
            { label: 'Energy / mo', color: '#f5b942', get: s => Number(s.resources?.energy?.balance || 0) }
        ]
        : [
            { label: 'Fleet Power', color: '#fb7185', get: s => Number(s.military_power || 0) },
            { label: 'Economy Power', color: '#f5b942', get: s => Number(s.economy_power || 0) },
            { label: 'Tech Power', color: '#38bdf8', get: s => Number(s.tech_power || 0) }
        ];

    const seriesPeaks = seriesDefs.map(sd => Math.max(1, ...hist.map(pt => sd.get(pt))));

    if (legendEl) {
        legendEl.innerHTML = seriesDefs.map((sd, i) => {
            const peakNote = isNorm ? ` <span style="color:var(--text-muted); font-weight:400;">(peak ${formatCompact(seriesPeaks[i])})</span>` : '';
            return `<span class="chart-legend-item"><span class="chart-swatch" style="background:${sd.color};"></span>${sd.label}${peakNote}</span>`;
        }).join('');
    }

    const rawRect = canvas.parentElement.getBoundingClientRect();
    const rect = (rawRect.width > 0 && rawRect.height > 0) ? rawRect : fallbackRect;
    if (!rect || !rect.width || !rect.height) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    const pad = { top: 20, right: 36, bottom: 32, left: isNorm ? 22 : 56 };
    const plotW = Math.max(40, w - pad.left - pad.right);
    const plotH = Math.max(40, h - pad.top - pad.bottom);

    let minVal = 0;
    let maxVal = isNorm ? 100 : 10;
    if (!isNorm) {
        seriesDefs.forEach(sd => {
            hist.forEach(pt => {
                const v = sd.get(pt);
                if (v < minVal) minVal = v;
                if (v > maxVal) maxVal = v;
            });
        });
        if (maxVal === minVal) maxVal = minVal + 10;
    }
    const range = maxVal - minVal;

    // Gridlines (omit Y-axis percentage labels in Scaled Comparison mode)
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const yTicks = 4;
    for (let i = 0; i <= yTicks; i++) {
        const val = minVal + (range * (yTicks - i)) / yTicks;
        const y = pad.top + (plotH * i) / yTicks;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();

        if (!isNorm) {
            ctx.fillStyle = '#6c7f99';
            ctx.fillText(formatCompact(val), pad.left - 8, y);
        }
    }

    // X-axis labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xCount = Math.min(6, hist.length);
    for (let i = 0; i < xCount; i++) {
        const idx = xCount === 1 ? 0 : Math.round((i * (hist.length - 1)) / (xCount - 1));
        const x = pad.left + (hist.length === 1 ? plotW / 2 : (idx / (hist.length - 1)) * plotW);
        ctx.fillStyle = '#6c7f99';
        ctx.fillText(hist[idx].date.slice(0, 7), x, pad.top + plotH + 9);
    }

    const xForIdx = idx => pad.left + (hist.length === 1 ? plotW / 2 : (idx / (hist.length - 1)) * plotW);
    const plotValue = (sd, sIdx, pt) => isNorm ? (sd.get(pt) / seriesPeaks[sIdx]) * 100 : sd.get(pt);
    const yForVal = v => pad.top + plotH - ((v - minVal) / range) * plotH;

    // Plot lines
    seriesDefs.forEach((sd, sIdx) => {
        ctx.beginPath();
        hist.forEach((pt, idx) => {
            const x = xForIdx(idx);
            const y = yForVal(plotValue(sd, sIdx, pt));
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = sd.color;
        ctx.lineWidth = 2.2;
        ctx.stroke();
    });

    // Hover crosshair
    const activeIdx = (chartHoverIdx >= 0 && chartHoverIdx < hist.length) ? chartHoverIdx : hist.length - 1;
    const hx = xForIdx(activeIdx);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(hx, pad.top);
    ctx.lineTo(hx, pad.top + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    const hoverPt = hist[activeIdx];
    const readouts = seriesDefs.map((sd, sIdx) => {
        const rawV = sd.get(hoverPt);
        const y = yForVal(plotValue(sd, sIdx, hoverPt));
        ctx.beginPath();
        ctx.arc(hx, y, 4, 0, Math.PI * 2);
        ctx.fillStyle = sd.color;
        ctx.fill();
        ctx.strokeStyle = '#070b12';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        return `<span style="color:${sd.color};">${sd.label}: <strong>${formatNum(rawV)}</strong></span>`;
    }).join('');

    if (hoverEl) {
        hoverEl.innerHTML = `<span class="date-badge">[${escapeHtml(hoverPt.date)}]</span> ${readouts}`;
    }

    ctx.restore();

    canvas.onmousemove = e => {
        const r = canvas.getBoundingClientRect();
        const mx = e.clientX - r.left;
        const frac = Math.max(0, Math.min(1, (mx - pad.left) / plotW));
        const nextIdx = Math.round(frac * (hist.length - 1));
        if (nextIdx !== chartHoverIdx) {
            chartHoverIdx = nextIdx;
            renderPowerChart(player, currentDate);
        }
    };
    canvas.onmouseleave = () => {
        if (chartHoverIdx !== -1) {
            chartHoverIdx = -1;
            renderPowerChart(player, currentDate);
        }
    };
}

// --- VISUAL BUILD TIMELINE (SWIMLANE VIEW) ---
function setVtZoom(val) {
    vtZoom = parseInt(val, 10) || 44;
    updateView(true);
}

function toggleVtEmpireRow(btn) {
    vtShowEmpireRow = !vtShowEmpireRow;
    btn.classList.toggle('active', vtShowEmpireRow);
    updateView(true);
}

function toggleVtMegaRow(btn) {
    vtShowMegaRow = !vtShowMegaRow;
    btn.classList.toggle('active', vtShowMegaRow);
    updateView(true);
}

function toggleVtTechRows(btn) {
    vtShowTechRows = !vtShowTechRows;
    btn.classList.toggle('active', vtShowTechRows);
    updateView(true);
}

function getTickClass(events, rowType) {
    if (rowType === 'physics' || rowType === 'society' || rowType === 'engineering' || rowType === 'mega') {
        return rowType;
    }
    const types = new Set(events.map(e => e.type));
    if (rowType === 'empire') {
        if (types.has('WAR_STARTED') || types.has('WAR_JOINED') || types.has('WAR_ENDED') || types.has('FEDERATION_FORMED') || types.has('FEDERATION_DISBANDED')) return 'war';
        if (types.has('DEFENSIVE_PACT_FORMED') || types.has('DEFENSIVE_PACT_BROKEN') || types.has('NAP_FORMED') || types.has('NAP_BROKEN')) return 'pact';
        if (types.has('ASCENSION_PERK')) return 'perk';
        if (types.has('TRADITION')) return 'tradition';
        if (types.has('AGENDA_LAUNCHED') || types.has('AGENDA_SELECTED')) return 'agenda';
        if (types.has('EDICT_ACTIVATED') || types.has('EDICT_REMOVED')) return 'edict';
        if (types.has('POLICY_CHANGED')) return 'policy';
        return 'gov';
    }
    if (types.has('LOST')) return 'lost';
    if (types.has('COLONIZED') || types.has('TAKEN')) return 'colonized';
    if (types.has('BLOCKER_REMOVED') && !types.has('BUILD')) return 'blocker';
    return '';
}

function getRowColor(rowType) {
    if (rowType === 'empire') return '#d8b4fe';
    if (rowType === 'mega') return '#67e8f9';
    if (rowType === 'physics') return '#7dd3fc';
    if (rowType === 'society') return '#6ee7b7';
    if (rowType === 'engineering') return '#fdba74';
    return '#fb7185';
}

function buildTickDetailHtml(info) {
    const headCls = info.rowType && info.rowType !== 'planet' ? `vt-tooltip-head ${info.rowType}` : 'vt-tooltip-head';
    const itemsHtml = info.events.map(ev => {
        const { text, cls } = formatEventLabel(ev);
        const iconPath = resolveEventIcon(ev);
        return `<li><img class="game-icon" data-dds="${escapeHtml(iconPath)}" alt=""><span class="${cls}">${escapeHtml(text)}</span></li>`;
    }).join('');
    return `
        <div class="${headCls}">
            <span>${escapeHtml(info.sourceName)}</span>
            <span class="vt-tooltip-date">Year ${Math.floor(info.elapsed)} (${escapeHtml(info.date)})</span>
        </div>
        <ul>${itemsHtml}</ul>
    `;
}

function renderRowNodes(byDateMap, rowKeyPrefix, sourceName, rowType, baseYear, leftPad, startAxisYear = 0) {
    const slotLastX = { center: -999, top: -999, bot: -999 };
    const minGap = 32;
    let html = '';

    const sortedEntries = Array.from(byDateMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));

    for (const [dStr, evList] of sortedEntries) {
        const elapsed = dateToElapsedYears(dStr, baseYear);
        const exactYr = dateToExactYearInt(dStr, baseYear);
        const x = leftPad + (elapsed - startAxisYear) * vtZoom;
        const key = `${rowKeyPrefix}::${dStr}`;
        const idx = vtTickRegistry.length;
        vtTickRegistry.push({ key, sourceName, date: dStr, elapsed: exactYr, events: evList, rowType });

        let slot = 'center';
        if (x - slotLastX.center >= minGap) slot = 'center';
        else if (x - slotLastX.top >= minGap) slot = 'top';
        else if (x - slotLastX.bot >= minGap) slot = 'bot';
        else {
            const order = [
                ['top', slotLastX.top],
                ['bot', slotLastX.bot],
                ['center', slotLastX.center]
            ].sort((a, b) => a[1] - b[1]);
            slot = order[0][0];
        }
        slotLastX[slot] = x;

        const topPct = slot === 'top' ? 26 : (slot === 'bot' ? 74 : 50);
        let stemHtml = '';
        if (slot === 'top') stemHtml = `<div class="vt-stem" style="left:${x}px; top:26%; height:24%;"></div>`;
        else if (slot === 'bot') stemHtml = `<div class="vt-stem" style="left:${x}px; top:50%; height:24%;"></div>`;

        const primaryEv = evList.find(e =>
            e.type === 'BUILD' || e.type === 'BLOCKER_REMOVED' || e.type === 'TECH' ||
            e.type === 'WAR_STARTED' || e.type === 'WAR_JOINED' || e.type === 'FEDERATION_FORMED' ||
            e.type === 'ASCENSION_PERK' || e.type === 'TRADITION'
        ) || evList[0];
        const iconPath = resolveEventIcon(primaryEv);
        const tCls = getTickClass(evList, rowType);
        const selCls = (vtSelectedKey === key) ? ' selected' : '';
        const countBadge = evList.length > 1 ? `<span class="vt-node-count">×${evList.length}</span>` : '';

        html += `
            ${stemHtml}
            <div class="vt-node ${tCls}${selCls}" style="left:${x}px; top:${topPct}%;" data-tick-idx="${idx}">
                <img data-dds="${escapeHtml(iconPath)}" alt="${escapeHtml(primaryEv.item || primaryEv.type)}">
                ${countBadge}
            </div>
        `;
    }
    return html;
}

function renderVisualTimeline(player, currentDate, preserveScroll = false, minDate = '') {
    const scrollWrap = document.getElementById('vt-scroll-wrap');
    const stage = document.getElementById('vt-stage');
    if (!scrollWrap || !stage || !player) return;

    const prevLeft = scrollWrap.scrollLeft;
    const prevTop = scrollWrap.scrollTop;

    const baseYear = globalDates.length ? (parseInt(globalDates[0].split('.')[0], 10) || 2200) : 2200;
    const currentElapsed = dateToElapsedYears(currentDate, baseYear);
    const minElapsed = minDate ? dateToElapsedYears(minDate, baseYear) : 0;
    const startAxisYear = Math.max(0, Math.floor(minElapsed / 5) * 5);
    const maxAxisYear = Math.max(startAxisYear + 10, Math.ceil((currentElapsed + 1) / 5) * 5);

    const leftPad = 148;
    const rightPad = 56;
    const totalWidth = leftPad + ((maxAxisYear - startAxisYear) * vtZoom) + rightPad;
    const nowX = leftPad + ((currentElapsed - startAxisYear) * vtZoom);

    vtTickRegistry = [];

    let axisMarksHtml = `<div class="vt-axis-title">Years</div>`;
    let gridlinesHtml = '';

    for (let yr = startAxisYear; yr <= maxAxisYear; yr += 5) {
        const x = leftPad + (yr - startAxisYear) * vtZoom;
        axisMarksHtml += `
            <div class="vt-year-mark" style="left:${x}px;">
                <div class="vt-year-elapsed">${yr}</div>
                <div class="vt-year-cal">${baseYear + yr}</div>
            </div>
        `;
        gridlinesHtml += `<div class="vt-gridline" style="left:${x}px;"></div>`;
    }

    if (vtZoom >= 42) {
        for (let yr = startAxisYear + 1; yr <= maxAxisYear; yr++) {
            if (yr % 5 === 0) continue;
            const x = leftPad + (yr - startAxisYear) * vtZoom;
            gridlinesHtml += `<div class="vt-gridline minor" style="left:${x}px;"></div>`;
        }
    }

    const nowLineHtml = `<div class="vt-now-line" style="left:${nowX}px;" title="Current Date: ${escapeHtml(currentDate)}"></div>`;
    const fullBarW = Math.max(4, nowX - leftPad);

    let rowsHtml = '';

    if (vtShowEmpireRow && player.empire_events && player.empire_events.length > 0) {
        const empEvts = player.empire_events.filter(e => (!minDate || e.date >= minDate) && e.date <= currentDate && (!vtShowMegaRow || !MEGA_EVENT_TYPES.has(e.type)));
        if (empEvts.length > 0) {
            const byDate = new Map();
            empEvts.forEach(ev => {
                if (!byDate.has(ev.date)) byDate.set(ev.date, []);
                byDate.get(ev.date).push(ev);
            });
            const nodesHtml = renderRowNodes(byDate, 'EMPIRE', 'Empire Events', 'empire', baseYear, leftPad, startAxisYear);
            rowsHtml += `
                <div class="vt-row empire-row">
                    <div class="vt-planet-label" style="left:${leftPad - 138}px;" title="Empire Milestones">EMPIRE</div>
                    <div class="vt-bar" style="left:${leftPad}px; width:${fullBarW}px;"></div>
                    ${nodesHtml}
                </div>
            `;
        }
    }

    if (vtShowMegaRow && player.empire_events && player.empire_events.length > 0) {
        const megaEvts = player.empire_events.filter(e => (!minDate || e.date >= minDate) && e.date <= currentDate && MEGA_EVENT_TYPES.has(e.type));
        if (megaEvts.length > 0) {
            const byDate = new Map();
            megaEvts.forEach(ev => {
                if (!byDate.has(ev.date)) byDate.set(ev.date, []);
                byDate.get(ev.date).push(ev);
            });
            const nodesHtml = renderRowNodes(byDate, 'MEGA', 'Megastructures', 'mega', baseYear, leftPad, startAxisYear);
            rowsHtml += `
                <div class="vt-row mega-row">
                    <div class="vt-planet-label" style="left:${leftPad - 138}px;" title="Megastructures & Kilostructures (${megaEvts.length} events)">MEGASTRUCTURES</div>
                    <div class="vt-bar" style="left:${leftPad}px; width:${fullBarW}px;"></div>
                    ${nodesHtml}
                </div>
            `;
        }
    }

    if (vtShowTechRows && player.tech_events) {
        const techAreas = [
            { id: 'physics', label: 'PHYSICS', title: 'Physics Research', icon: '/gfx/interface/icons/resources/physics_research.dds' },
            { id: 'society', label: 'SOCIETY', title: 'Society Research', icon: '/gfx/interface/icons/resources/society_research.dds' },
            { id: 'engineering', label: 'ENGINEERING', title: 'Engineering Research', icon: '/gfx/interface/icons/resources/engineering_research.dds' }
        ];
        for (const area of techAreas) {
            const areaEvts = player.tech_events
                .filter(t => (!minDate || t.date >= minDate) && t.date <= currentDate && !t.starting && (t.area || 'physics') === area.id)
                .map(t => ({
                    date: t.date,
                    type: 'TECH',
                    item: `${t.name} (T${t.tier || 1})`,
                    area: area.id,
                    icon: t.icon || area.icon,
                    key: t.key
                }));
            const byDate = new Map();
            areaEvts.forEach(ev => {
                if (!byDate.has(ev.date)) byDate.set(ev.date, []);
                byDate.get(ev.date).push(ev);
            });
            const nodesHtml = renderRowNodes(byDate, `TECH_${area.id}`, area.title, area.id, baseYear, leftPad, startAxisYear);
            rowsHtml += `
                <div class="vt-row ${area.id}-row">
                    <div class="vt-planet-label" style="left:${leftPad - 138}px;" title="${area.title} (${areaEvts.length} unlocked)">
                        <img data-dds="${area.icon}" alt="${area.label}"><span>${area.label}</span>
                    </div>
                    <div class="vt-bar" style="left:${leftPad}px; width:${fullBarW}px;"></div>
                    ${nodesHtml}
                </div>
            `;
        }
    }

    const planetEntries = [];
    for (const [planetId, pObj] of Object.entries(player.planets || {})) {
        const evs = (pObj.builds || [])
            .filter(b => (!minDate || b.date >= minDate) && b.date <= currentDate)
            .sort((a, b) => a.date.localeCompare(b.date));
        if (evs.length === 0) continue;

        const startElapsed = Math.max(startAxisYear, dateToElapsedYears(evs[0].date, baseYear));
        const segments = [];
        let segStart = startElapsed;
        let owned = true;
        for (const ev of evs) {
            const evElapsed = Math.max(startAxisYear, dateToElapsedYears(ev.date, baseYear));
            if (ev.type === 'LOST' && owned) {
                segments.push([segStart, Math.max(segStart, evElapsed)]);
                owned = false;
            } else if ((ev.type === 'TAKEN' || ev.type === 'COLONIZED') && !owned) {
                segStart = evElapsed;
                owned = true;
            }
        }
        if (owned) segments.push([segStart, Math.max(segStart, currentElapsed)]);

        planetEntries.push({
            planetId,
            name: pObj.name || `Planet ${planetId}`,
            startElapsed,
            startYearInt: dateToExactYearInt(evs[0].date, baseYear),
            segments,
            events: evs
        });
    }

    planetEntries.sort((a, b) => a.startElapsed - b.startElapsed || a.name.localeCompare(b.name));

    if (planetEntries.length === 0 && !rowsHtml) {
        stage.style.width = '100%';
        stage.innerHTML = `<div style="padding:24px; color:var(--text-muted);">No planetary builds recorded in this range.</div>`;
        return;
    }

    for (const p of planetEntries) {
        const startX = leftPad + (p.startElapsed - startAxisYear) * vtZoom;
        const labelLeft = Math.max(4, startX - 138);
        const barsHtml = p.segments.map(([s0, s1]) => {
            const bx = leftPad + (s0 - startAxisYear) * vtZoom;
            const bw = Math.max(4, (s1 - s0) * vtZoom);
            return `<div class="vt-bar" style="left:${bx}px; width:${bw}px;"></div>`;
        }).join('');

        const byDate = new Map();
        p.events.forEach(ev => {
            if (!byDate.has(ev.date)) byDate.set(ev.date, []);
            byDate.get(ev.date).push(ev);
        });
        const nodesHtml = renderRowNodes(byDate, p.planetId, p.name, 'planet', baseYear, leftPad, startAxisYear);

        rowsHtml += `
            <div class="vt-row">
                <div class="vt-planet-label" style="left:${labelLeft}px;" title="${escapeHtml(p.name)} (Started Year ${p.startYearInt})">${escapeHtml(p.name)}</div>
                ${barsHtml}
                ${nodesHtml}
            </div>
        `;
    }

    stage.style.width = `${totalWidth}px`;
    stage.innerHTML = `
        <div class="vt-axis-header">${axisMarksHtml}</div>
        ${gridlinesHtml}
        ${nowLineHtml}
        <div class="vt-rows">${rowsHtml}</div>
    `;
    hydrateDdsImages(stage);

    if (preserveScroll) {
        scrollWrap.scrollLeft = prevLeft;
        scrollWrap.scrollTop = prevTop;
    }
}

// Delegated tooltip & click handlers for Build Timeline
(() => {
    const stage = document.getElementById('vt-stage');
    const tooltip = document.getElementById('vt-tooltip');
    const detailBar = document.getElementById('vt-detail-bar');
    if (!stage || !tooltip || !detailBar) return;

    function positionTooltip(e) {
        const pad = 14;
        const tw = tooltip.offsetWidth || 280;
        const th = tooltip.offsetHeight || 90;
        const left = Math.min(e.clientX + pad, window.innerWidth - tw - 12);
        const top = Math.min(e.clientY + pad, window.innerHeight - th - 12);
        tooltip.style.left = `${Math.max(8, left)}px`;
        tooltip.style.top = `${Math.max(8, top)}px`;
    }

    stage.addEventListener('mouseover', e => {
        const node = e.target.closest('.vt-node');
        if (!node) return;
        const info = vtTickRegistry[parseInt(node.dataset.tickIdx, 10)];
        if (!info) return;
        tooltip.innerHTML = buildTickDetailHtml(info);
        hydrateDdsImages(tooltip);
        tooltip.style.display = 'block';
        positionTooltip(e);
    });

    stage.addEventListener('mousemove', e => {
        if (tooltip.style.display === 'block') positionTooltip(e);
    });

    stage.addEventListener('mouseout', e => {
        if (e.target.closest('.vt-node')) tooltip.style.display = 'none';
    });

    stage.addEventListener('click', e => {
        const node = e.target.closest('.vt-node');
        if (!node) return;
        const info = vtTickRegistry[parseInt(node.dataset.tickIdx, 10)];
        if (!info) return;
        vtSelectedKey = info.key;
        stage.querySelectorAll('.vt-node.selected').forEach(el => el.classList.remove('selected'));
        node.classList.add('selected');

        const summaryItems = info.events.map(ev => {
            const { text, cls } = formatEventLabel(ev);
            const iconPath = resolveEventIcon(ev);
            return `<span class="vt-detail-item"><img class="game-icon" data-dds="${escapeHtml(iconPath)}" alt=""><span class="${cls}">${escapeHtml(text)}</span></span>`;
        }).join(' <span style="color:var(--text-muted);">&middot;</span> ');
        const nameColor = getRowColor(info.rowType);
        detailBar.innerHTML = `
            <strong style="color:${nameColor};">${escapeHtml(info.sourceName)}</strong>
            <span class="date-badge">[${escapeHtml(info.date)} · Year ${Math.floor(info.elapsed)}]</span>
            ${summaryItems}
        `;
        hydrateDdsImages(detailBar);
    });
})();

// --- INTERACTIVE GALAXY & SPAWN MAP ENGINE ---
const GalaxySpawnMap = (() => {
    const canvas = document.getElementById('galaxy-canvas');
    const ctx = canvas.getContext('2d');
    let mapData = null;
    let sysById = new Map();
    let transform = { scale: 1, x: 0, y: 0 };
    let isDragging = false;
    let dragStart = { x: 0, y: 0 };
    let hoveredSys = null;
    let selectedSys = null;
    let initialized = false;

    const ENCLAVE_COLORS = {
        curators: '#3b82f6',
        shroudwalker: '#a855f7',
        artists: '#ec4899',
        traders: '#22c55e',
        salvager: '#a16207',
        mercenary: '#eab308',
        mindwarden: '#ef4444'
    };

    const WANDERLUST_META = {
        ancient_wonders_system: { color: '#00ffff', label: 'Ancient Wonder' },
        antique_threat_system: { color: '#ffa500', label: 'Antique Threat' },
        galactic_landmark_system: { color: '#ff00ff', label: 'Galactic Landmark' },
        natural_spectacle_system: { color: '#32cd32', label: 'Natural Spectacle' },
        precursor_system: { color: '#14b8a6', label: 'Precursor' },
        space_ecology_system: { color: '#a3e635', label: 'Space Ecology' }
    };

    function hasData() {
        return Boolean(mapData && mapData.systems && mapData.systems.length > 0);
    }

    function load(data) {
        if (!data || !data.systems || data.systems.length === 0) return;
        mapData = data;
        sysById = new Map(data.systems.map(s => [s.id, s]));

        const hwCount = data.systems.filter(s => s.is_homeworld).length;
        const conflictCount = (data.conflict_system_ids || []).length;
        document.getElementById('map-summary-badge').textContent =
            `${data.systems.length} stars · ${hwCount} homeworlds · ${conflictCount} spawn conflict(s)`;

        const conflictBox = document.getElementById('map-conflict-summary');
        if (conflictCount > 0) {
            const items = data.conflict_system_ids.map(id => {
                const s = sysById.get(id);
                return s ? `<li><strong style="color:#fb7185;">${escapeHtml(s.name)}</strong> (#${s.id}): ${escapeHtml((s.claimed_by || []).join(' vs. '))}</li>` : '';
            }).join('');
            conflictBox.innerHTML = `<div class="map-section-title" style="color:#fb7185;">⚠️ Illegal Spawn Collisions (${conflictCount})</div>
                <ul style="margin:0; padding-left:18px; font-size:0.82em; color:var(--text-secondary);">${items}</ul>`;
        } else {
            conflictBox.innerHTML = `<div class="map-section-title" style="color:#65d788;">✓ Spawn Check Passed</div>
                <div style="font-size:0.82em; color:var(--text-muted);">No 5-jump homeworld collisions after rerouting.</div>`;
        }

        if (!initialized) {
            setupEvents();
            initialized = true;
        }
    }

    function resizeAndFit() {
        const rect = canvas.parentElement.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = rect.width * dpr;
        canvas.height = rect.height * dpr;
        fitView();
    }

    function fitView() {
        if (!mapData || !mapData.systems.length) return;
        const rect = canvas.parentElement.getBoundingClientRect();
        const xs = mapData.systems.map(s => s.x);
        const ys = mapData.systems.map(s => s.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs);
        const minY = Math.min(...ys), maxY = Math.max(...ys);
        const spanX = Math.max(1, maxX - minX);
        const spanY = Math.max(1, maxY - minY);

        transform.scale = Math.min(rect.width / spanX, rect.height / spanY) * 0.86;
        transform.x = rect.width / 2 - ((minX + maxX) / 2) * transform.scale;
        transform.y = rect.height / 2 - ((minY + maxY) / 2) * transform.scale;
        draw();
    }

    function toScreen(sys) {
        return {
            x: sys.x * transform.scale + transform.x,
            y: sys.y * transform.scale + transform.y
        };
    }

    function drawStar(cx, cy, spikes, outerR, innerR, fillStyle, strokeStyle) {
        let rot = Math.PI / 2 * 3;
        let step = Math.PI / spikes;
        ctx.beginPath();
        ctx.moveTo(cx, cy - outerR);
        for (let i = 0; i < spikes; i++) {
            ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
            rot += step;
            ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
            rot += step;
        }
        ctx.closePath();
        ctx.fillStyle = fillStyle;
        ctx.fill();
        if (strokeStyle) {
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = 1.2;
            ctx.stroke();
        }
    }

    function drawPolygon(cx, cy, sides, r, fillStyle, strokeStyle, rotation = 0) {
        ctx.beginPath();
        for (let i = 0; i < sides; i++) {
            const angle = rotation + (i * 2 * Math.PI) / sides;
            const px = cx + r * Math.cos(angle);
            const py = cy + r * Math.sin(angle);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = fillStyle;
        ctx.fill();
        if (strokeStyle) {
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = 1.2;
            ctx.stroke();
        }
    }

    function draw() {
        if (!mapData || !canvas.width) return;
        const dpr = window.devicePixelRatio || 1;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const width = canvas.width / dpr;
        const height = canvas.height / dpr;
        ctx.clearRect(0, 0, width, height);

        const showReach = document.getElementById('layer-reach')?.checked;
        const showConflicts = document.getElementById('layer-conflicts')?.checked;
        const showHwLabels = document.getElementById('layer-hw-labels')?.checked;
        const showT1T2 = document.getElementById('layer-t1t2')?.checked;
        const showEnclaves = document.getElementById('layer-enclaves')?.checked;
        const showFeMar = document.getElementById('layer-fe-mar')?.checked;
        const showWanderlust = document.getElementById('layer-wanderlust')?.checked;
        const showAllNames = document.getElementById('layer-sys-names')?.checked;
        const searchQuery = (document.getElementById('map-search')?.value || '').trim().toLowerCase();

        ctx.strokeStyle = 'rgba(150, 175, 195, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const [id1, id2] of (mapData.normal_lanes || [])) {
            const s1 = sysById.get(id1), s2 = sysById.get(id2);
            if (!s1 || !s2) continue;
            const p1 = toScreen(s1), p2 = toScreen(s2);
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
        }
        ctx.stroke();

        ctx.strokeStyle = showReach ? 'rgba(101, 215, 136, 0.85)' : 'rgba(150, 175, 195, 0.25)';
        ctx.lineWidth = showReach ? 2.2 : 1;
        ctx.beginPath();
        for (const [id1, id2] of (mapData.reach_lanes || [])) {
            const s1 = sysById.get(id1), s2 = sysById.get(id2);
            if (!s1 || !s2) continue;
            const p1 = toScreen(s1), p2 = toScreen(s2);
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
        }
        ctx.stroke();

        if (showConflicts && (mapData.conflict_lanes || []).length > 0) {
            ctx.strokeStyle = '#ff3b30';
            ctx.lineWidth = 2.8;
            ctx.beginPath();
            for (const [id1, id2] of mapData.conflict_lanes) {
                const s1 = sysById.get(id1), s2 = sysById.get(id2);
                if (!s1 || !s2) continue;
                const p1 = toScreen(s1), p2 = toScreen(s2);
                ctx.moveTo(p1.x, p1.y);
                ctx.lineTo(p2.x, p2.y);
            }
            ctx.stroke();
        }

        for (const sys of mapData.systems) {
            const p = toScreen(sys);
            if (p.x < -40 || p.x > width + 40 || p.y < -40 || p.y > height + 40) continue;

            const isSearchMatch = searchQuery && (
                sys.name.toLowerCase().includes(searchQuery) ||
                (sys.owner && sys.owner.player.toLowerCase().includes(searchQuery)) ||
                (sys.owner && sys.owner.empire.toLowerCase().includes(searchQuery))
            );

            if (showConflicts && sys.is_conflict) {
                ctx.beginPath();
                ctx.arc(p.x, p.y, 9, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(255, 59, 48, 0.32)';
                ctx.fill();
                ctx.strokeStyle = '#ff3b30';
                ctx.lineWidth = 1.5;
                ctx.stroke();
            }

            if (sys.is_homeworld) {
                drawStar(p.x, p.y, 5, 7.5, 3.5, '#ffd700', '#111');
            } else if (showFeMar && sys.is_fe) {
                drawPolygon(p.x, p.y, 4, 6.5, '#ffffff', '#000', Math.PI / 4);
            } else if (showFeMar && sys.is_marauder) {
                drawPolygon(p.x, p.y, 6, 6.5, '#ff4081', '#fff', 0);
            } else if (showEnclaves && sys.enclave) {
                const eColor = ENCLAVE_COLORS[sys.enclave] || '#eab308';
                drawPolygon(p.x, p.y, 4, 6.5, eColor, '#fff', 0);
            } else if (showWanderlust && sys.wanderlust && sys.wanderlust.length > 0) {
                const wColor = WANDERLUST_META[sys.wanderlust[0]]?.color || '#00ffff';
                drawPolygon(p.x, p.y, 3, 6.5, wColor, '#fff', -Math.PI / 2);
            } else if (showT1T2 && sys.is_t1_t2) {
                ctx.beginPath();
                ctx.arc(p.x, p.y, 3.8, 0, Math.PI * 2);
                ctx.fillStyle = '#ff9800';
                ctx.fill();
            } else {
                ctx.beginPath();
                ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
                ctx.fill();
            }

            if (isSearchMatch || sys === hoveredSys || sys === selectedSys) {
                ctx.beginPath();
                ctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
                ctx.strokeStyle = isSearchMatch ? '#ffd700' : '#2dd4bf';
                ctx.lineWidth = 2;
                ctx.stroke();
            }

            if (sys.is_homeworld && showHwLabels) {
                const rawLabel = sys.owner ? sys.owner.player : (sys.name === 'colosseum_capital_formatting' ? (sys.claimed_by?.[0] || 'Homeworld') : sys.name);
                ctx.font = 'bold 11px "Inter", sans-serif';
                ctx.fillStyle = '#fef08a';
                ctx.strokeStyle = 'rgba(0,0,0,0.88)';
                ctx.lineWidth = 3;
                ctx.strokeText(rawLabel, p.x + 9, p.y + 4);
                ctx.fillText(rawLabel, p.x + 9, p.y + 4);
            } else if (showAllNames && transform.scale > 1.35) {
                ctx.font = '10px "Inter", sans-serif';
                ctx.fillStyle = '#9fb0c7';
                ctx.fillText(sys.name, p.x + 6, p.y + 3);
            }
        }
        ctx.restore();
    }

    function getSnapshotDataUrl() {
        if (!canvas.width || !canvas.height) return '';
        const out = document.createElement('canvas');
        out.width = canvas.width;
        out.height = canvas.height;
        const octx = out.getContext('2d');
        const grad = octx.createRadialGradient(
            out.width / 2, out.height / 2, 10,
            out.width / 2, out.height / 2, Math.max(out.width, out.height) * 0.65
        );
        grad.addColorStop(0, '#0a1420');
        grad.addColorStop(1, '#04070d');
        octx.fillStyle = grad;
        octx.fillRect(0, 0, out.width, out.height);
        octx.drawImage(canvas, 0, 0);
        return out.toDataURL('image/png');
    }

    function updateInspector(sys) {
        const box = document.getElementById('map-sys-details');
        if (!sys) {
            box.innerHTML = `<span class="muted-note">Hover or click any star system on the map to inspect its spawn status, hyperlanes, and points of interest.</span>`;
            return;
        }
        const badges = [];
        if (sys.is_homeworld) {
            const who = sys.owner ? `${escapeHtml(sys.owner.player)} (${escapeHtml(sys.owner.empire)})` : 'Homeworld';
            badges.push(`<div>🏠 <strong style="color:#ffd700;">Homeworld:</strong> ${who}</div>`);
        }
        if (sys.is_t1_t2) badges.push(`<div>🪐 <strong style="color:#ff9800;">Guaranteed Neighbor (T1/T2 Colony)</strong></div>`);
        if (sys.is_fe) badges.push(`<div>🏛️ <strong style="color:#fff;">Fallen Empire System</strong></div>`);
        if (sys.is_marauder) badges.push(`<div>🏴‍☠️ <strong style="color:#ff4081;">Marauder System</strong></div>`);
        if (sys.enclave) badges.push(`<div>🛰️ <strong style="color:#2dd4bf;">Enclave:</strong> ${escapeHtml(sys.enclave.toUpperCase())}</div>`);
        if (sys.wanderlust && sys.wanderlust.length > 0) {
            const wLabels = sys.wanderlust.map(w => WANDERLUST_META[w]?.label || w).join(', ');
            badges.push(`<div>✨ <strong style="color:#00ffff;">Wanderlust POI:</strong> ${escapeHtml(wLabels)}</div>`);
        }
        if (sys.claimed_by && sys.claimed_by.length > 0) {
            const cColor = sys.is_conflict ? '#fb7185' : '#65d788';
            const cTitle = sys.is_conflict ? '⚠️ Spawn Conflict Claimants' : '5-Jump Reach Claimed By';
            badges.push(`<div><strong style="color:${cColor};">${cTitle}:</strong> ${escapeHtml(sys.claimed_by.join(', '))}</div>`);
        }

        box.innerHTML = `
            <div style="font-size:1.06em; font-weight:700; color:#2dd4bf; margin-bottom:4px;">
                ${escapeHtml(sys.name)} <span style="color:var(--text-muted); font-weight:400; font-size:0.84em;">(#${sys.id})</span>
            </div>
            <div style="font-size:0.8em; color:var(--text-muted); margin-bottom:6px; font-family:var(--font-mono);">Coords: (${sys.x}, ${sys.y})</div>
            ${badges.join('') || '<div style="color:var(--text-muted);">Standard Star System</div>'}
        `;
    }

    function findNearestSystem(mx, my) {
        if (!mapData) return null;
        let best = null;
        let bestDist = 14;
        for (const sys of mapData.systems) {
            const p = toScreen(sys);
            const d = Math.hypot(p.x - mx, p.y - my);
            if (d < bestDist) {
                bestDist = d;
                best = sys;
            }
        }
        return best;
    }

    function setupEvents() {
        window.addEventListener('resize', () => {
            if (document.getElementById('view-map').classList.contains('active')) resizeAndFit();
            if (document.getElementById('tab-power-chart').classList.contains('active')) {
                const player = timelineData?.players?.[document.getElementById('player-select').value];
                const currentDate = globalDates[parseInt(document.getElementById('timeline-slider').value, 10)] || '';
                if (player) renderPowerChart(player, currentDate);
            }
        });

        canvas.addEventListener('wheel', e => {
            e.preventDefault();
            const rect = canvas.getBoundingClientRect();
            const mx = e.clientX - rect.left;
            const my = e.clientY - rect.top;
            const zoomFactor = e.deltaY < 0 ? 1.18 : 0.85;
            const newScale = Math.max(0.25, Math.min(18, transform.scale * zoomFactor));
            transform.x = mx - (mx - transform.x) * (newScale / transform.scale);
            transform.y = my - (my - transform.y) * (newScale / transform.scale);
            transform.scale = newScale;
            draw();
        }, { passive: false });

        canvas.addEventListener('mousedown', e => {
            isDragging = true;
            dragStart = { x: e.clientX - transform.x, y: e.clientY - transform.y };
        });

        window.addEventListener('mouseup', () => { isDragging = false; });

        canvas.addEventListener('mousemove', e => {
            const rect = canvas.getBoundingClientRect();
            const mx = e.clientX - rect.left;
            const my = e.clientY - rect.top;
            if (isDragging) {
                transform.x = e.clientX - dragStart.x;
                transform.y = e.clientY - dragStart.y;
                draw();
                return;
            }
            const hit = findNearestSystem(mx, my);
            if (hit !== hoveredSys) {
                hoveredSys = hit;
                updateInspector(hoveredSys || selectedSys);
                draw();
            }
        });

        canvas.addEventListener('click', e => {
            const rect = canvas.getBoundingClientRect();
            const hit = findNearestSystem(e.clientX - rect.left, e.clientY - rect.top);
            selectedSys = hit;
            updateInspector(selectedSys || hoveredSys);
            draw();
        });
    }

    return { hasData, load, draw, fitView, resizeAndFit, getSnapshotDataUrl };
})();

// --- OFFLINE INTERACTIVE HTML EXPORT ---
const assetDataUrlCache = new Map();

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadMapPng() {
    const dataUrl = GalaxySpawnMap.getSnapshotDataUrl();
    if (!dataUrl) {
        alert("Galaxy map is not loaded yet.");
        return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${safeFilenamePart(currentMatchMeta?.title || timelineData?.campaign_name || 'Stellaris')}_galaxy_map.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
}

async function fetchAssetAsDataUrl(assetUrl) {
    if (!assetUrl) return '';
    if (assetUrl.startsWith('data:')) return assetUrl;
    if (assetDataUrlCache.has(assetUrl)) return assetDataUrlCache.get(assetUrl);
    try {
        const res = await fetch(assetUrl);
        if (!res.ok) return '';
        const blob = await res.blob();
        const dataUrl = await new Promise(resolve => {
            const r = new FileReader();
            r.onload = () => resolve(r.result || '');
            r.onerror = () => resolve('');
            r.readAsDataURL(blob);
        });
        if (dataUrl) assetDataUrlCache.set(assetUrl, dataUrl);
        return dataUrl;
    } catch (_) {
        return '';
    }
}

async function inlineCloneImagesAsDataUrls(rootEl) {
    const imgs = Array.from(rootEl.querySelectorAll('img'));
    const uniqueUrls = new Set();
    const imgTargets = imgs.map(img => {
        const raw = img.getAttribute('src') || resolveAssetUrl(img.getAttribute('data-dds'));
        if (raw && !raw.startsWith('data:')) uniqueUrls.add(raw);
        return { img, raw };
    });

    const urlList = Array.from(uniqueUrls);
    const CONCURRENCY = 12;
    for (let i = 0; i < urlList.length; i += CONCURRENCY) {
        await Promise.all(urlList.slice(i, i + CONCURRENCY).map(u => fetchAssetAsDataUrl(u)));
    }

    for (const { img, raw } of imgTargets) {
        img.removeAttribute('loading');
        img.removeAttribute('data-dds');
        if (!raw) continue;
        if (raw.startsWith('data:')) continue;
        const dataUrl = assetDataUrlCache.get(raw);
        if (dataUrl) {
            img.setAttribute('src', dataUrl);
            img.style.display = '';
        } else {
            img.style.display = 'none';
        }
    }
}

function populateExportDateSelect(selectEl, selectedDate) {
    if (!selectEl || !globalDates.length) return;
    const baseYear = parseInt(globalDates[0].split('.')[0], 10) || 2200;
    selectEl.innerHTML = globalDates.map(d => {
        const yr = dateToExactYearInt(d, baseYear);
        return `<option value="${escapeHtml(d)}">${escapeHtml(d)} (Year ${yr})</option>`;
    }).join('');
    if (selectedDate && globalDates.includes(selectedDate)) {
        selectEl.value = selectedDate;
    }
}

function syncExportModalState() {
    const incSnap = document.getElementById('exp-include-snapshot')?.checked;
    const snapRow = document.getElementById('exp-snapshot-date-row');
    if (snapRow) snapRow.classList.toggle('disabled', !incSnap);
}

function applyBuildOrderPreset() {
    const snapCb = document.getElementById('exp-include-snapshot');
    if (snapCb) snapCb.checked = false;
    document.getElementById('exp-tab-builds').checked = true;
    document.getElementById('exp-tab-vt').checked = true;
    document.getElementById('exp-tab-chart').checked = false;
    document.getElementById('exp-tab-techs').checked = false;
    document.getElementById('exp-tab-fleets').checked = false;
    syncExportModalState();
}

function applyAllTabsPreset() {
    const snapCb = document.getElementById('exp-include-snapshot');
    if (snapCb) snapCb.checked = true;
    document.getElementById('exp-tab-builds').checked = true;
    document.getElementById('exp-tab-vt').checked = true;
    document.getElementById('exp-tab-chart').checked = true;
    document.getElementById('exp-tab-techs').checked = true;
    document.getElementById('exp-tab-fleets').checked = true;
    syncExportModalState();
}

function openExportModal() {
    if (!timelineData || !globalDates.length) return;
    const modal = document.getElementById('export-modal');
    const activeMain = document.querySelector('.main-view.active');
    const currentDate = globalDates[parseInt(document.getElementById('timeline-slider').value, 10)] || globalDates[globalDates.length - 1];

    const empOpts = document.getElementById('export-empire-opts');
    const otherOpts = document.getElementById('export-other-opts');
    const titleEl = document.getElementById('export-modal-title');

    if (activeMain && activeMain.id === 'view-empire') {
        const pid = document.getElementById('player-select').value;
        const player = timelineData.players[pid];
        if (titleEl) titleEl.textContent = `Export Empire Report — ${player?.name || 'Empire'}`;
        if (empOpts) empOpts.style.display = 'flex';
        if (otherOpts) otherOpts.style.display = 'none';

        populateExportDateSelect(document.getElementById('exp-snapshot-date'), currentDate);
        populateExportDateSelect(document.getElementById('exp-from-date'), globalDates[0]);
        populateExportDateSelect(document.getElementById('exp-to-date'), currentDate);
        syncExportModalState();
    } else {
        const viewId = activeMain?.id || 'view-leaderboard';
        const labels = {
            'view-roster': ['Export Match Roster', 'All players, origins, civics, ethics, governments, and telemetry at the selected date.'],
            'view-leaderboard': ['Export Leaderboard', 'Galactic standings at the selected date (sortable & searchable offline).'],
            'view-notifications': ['Export Match Alerts', 'Match alert log up to the selected date (searchable offline).'],
            'view-ideologies': ['Export Galactic Ideologies', 'Active ideologies, tenets, custodians, and members at the selected date.'],
            'view-map': ['Export Galaxy & Spawn Map', 'Exports the current galaxy map snapshot, legend, and spawn collision check.']
        };
        const [hdr, desc] = labels[viewId] || ['Export Offline HTML', 'Export interactive offline snapshot.'];
        if (titleEl) titleEl.textContent = hdr;
        if (empOpts) empOpts.style.display = 'none';
        if (otherOpts) otherOpts.style.display = 'flex';
        document.getElementById('exp-other-desc').textContent = desc;
        const dateRow = document.getElementById('exp-other-date-row');
        if (viewId === 'view-map') {
            if (dateRow) dateRow.style.display = 'none';
        } else {
            if (dateRow) dateRow.style.display = 'flex';
            populateExportDateSelect(document.getElementById('exp-other-date'), currentDate);
        }
    }

    if (modal) modal.style.display = 'flex';
}

function closeExportModal() {
    const modal = document.getElementById('export-modal');
    if (modal) modal.style.display = 'none';
}

async function runConfiguredHtmlExport() {
    if (!timelineData) return;
    const confirmBtn = document.getElementById('btn-confirm-export');
    const origBtnHtml = confirmBtn.innerHTML;
    confirmBtn.textContent = '⏳ Packaging HTML...';
    confirmBtn.disabled = true;

    const slider = document.getElementById('timeline-slider');
    const savedSliderVal = slider.value;
    const savedFeedFilter = feedFilter;
    const savedTechFilter = techFilter;
    const savedShowStarting = showStartingTechs;

    try {
        const activeMain = document.querySelector('.main-view.active');
        const campName = currentMatchMeta?.title || timelineData.campaign_name || 'Colosseum Match';
        const baseYear = globalDates.length ? (parseInt(globalDates[0].split('.')[0], 10) || 2200) : 2200;

        let styles = '';
        try {
            const cssRes = await fetch('styles.css');
            if (cssRes.ok) styles = await cssRes.text();
        } catch (_) {}

        let pageTitle = campName;
        let outFileName = `${safeFilenamePart(campName)}.html`;
        let bodyHtml = '';
        let extraScript = '';

        if (activeMain.id === 'view-empire') {
            const pid = document.getElementById('player-select').value;
            const player = timelineData.players[pid];
            const includeSnapshot = document.getElementById('exp-include-snapshot').checked;
            const snapshotDate = document.getElementById('exp-snapshot-date').value || globalDates[parseInt(savedSliderVal, 10)];
            let fromDate = document.getElementById('exp-from-date').value || globalDates[0];
            let toDate = document.getElementById('exp-to-date').value || snapshotDate;
            if (fromDate > toDate) [fromDate, toDate] = [toDate, fromDate];

            const wantedTabs = [
                { id: 'tab-builds', cb: 'exp-tab-builds', label: 'Timeline Feed' },
                { id: 'tab-visual-timeline', cb: 'exp-tab-vt', label: 'Build Timeline' },
                { id: 'tab-power-chart', cb: 'exp-tab-chart', label: 'Power Curves' },
                { id: 'tab-techs', cb: 'exp-tab-techs', label: 'Tech Research' },
                { id: 'tab-fleets', cb: 'exp-tab-fleets', label: 'Military Fleets' }
            ].filter(t => document.getElementById(t.cb)?.checked);

            if (!includeSnapshot && wantedTabs.length === 0) {
                alert('Select at least the Empire Snapshot or one tab to export.');
                return;
            }

            // 1. Render Empire Snapshot + Fleets at snapshotDate
            const snapIdx = Math.max(0, globalDates.indexOf(snapshotDate));
            slider.value = snapIdx;
            updateView(true);

            let profileClone = null;
            if (includeSnapshot) {
                profileClone = document.getElementById('empire-profile-panel').cloneNode(true);
                const sel = profileClone.querySelector('.empire-select-wrap');
                if (sel) sel.remove();
                const clonePol = profileClone.querySelector('#emp-policies-details');
                if (clonePol) clonePol.setAttribute('open', 'open');
                await inlineCloneImagesAsDataUrls(profileClone);
            }

            const fleetsClone = document.getElementById('tab-fleets').cloneNode(true);
            await inlineCloneImagesAsDataUrls(fleetsClone);

            // 2. Render Range Tabs (fromDate .. toDate)
            let offlineVtRegistry = [];
            let chartPng = '';
            const rightPanelClone = document.querySelector('.empire-right-panel').cloneNode(true);

            if (wantedTabs.some(t => t.id === 'tab-builds')) {
                renderBuildFeedForRange(player, toDate, fromDate, true);
                const bfClone = rightPanelClone.querySelector('#build-feed');
                if (bfClone) bfClone.innerHTML = document.getElementById('build-feed').innerHTML;
            }
            if (wantedTabs.some(t => t.id === 'tab-techs')) {
                renderTechFeedForRange(player, toDate, fromDate, true);
                const tfClone = rightPanelClone.querySelector('#tech-feed');
                if (tfClone) tfClone.innerHTML = document.getElementById('tech-feed').innerHTML;
            }
            if (wantedTabs.some(t => t.id === 'tab-fleets')) {
                const flClone = rightPanelClone.querySelector('#fleet-feed');
                if (flClone) flClone.innerHTML = fleetsClone.innerHTML;
            }
            if (wantedTabs.some(t => t.id === 'tab-visual-timeline')) {
                renderVisualTimeline(player, toDate, true, fromDate);
                const vtStageClone = rightPanelClone.querySelector('#vt-stage');
                if (vtStageClone) {
                    vtStageClone.style.width = document.getElementById('vt-stage').style.width;
                    vtStageClone.innerHTML = document.getElementById('vt-stage').innerHTML;
                }
                const vtAssetUrls = new Set();
                vtTickRegistry.forEach(info => info.events.forEach(ev => {
                    const u = resolveAssetUrl(resolveEventIcon(ev));
                    if (u) vtAssetUrls.add(u);
                }));
                const vtList = Array.from(vtAssetUrls);
                for (let i = 0; i < vtList.length; i += 12) {
                    await Promise.all(vtList.slice(i, i + 12).map(u => fetchAssetAsDataUrl(u)));
                }
                offlineVtRegistry = vtTickRegistry.map(info => ({
                    key: info.key,
                    sourceName: info.sourceName,
                    date: info.date,
                    elapsed: info.elapsed,
                    rowType: info.rowType,
                    events: info.events.map(ev => {
                        const { text, cls } = formatEventLabel(ev);
                        const u = resolveAssetUrl(resolveEventIcon(ev));
                        return { text, cls, src: assetDataUrlCache.get(u) || '' };
                    })
                }));
            }
            if (wantedTabs.some(t => t.id === 'tab-chart') || wantedTabs.some(t => t.id === 'tab-power-chart')) {
                renderPowerChart(player, toDate, { width: 920, height: 440 }, fromDate);
                const chartCanvas = document.getElementById('power-chart-canvas');
                chartPng = (chartCanvas && chartCanvas.width > 0) ? chartCanvas.toDataURL('image/png') : '';
                const legClone = rightPanelClone.querySelector('#power-chart-legend');
                if (legClone) legClone.innerHTML = document.getElementById('power-chart-legend').innerHTML;
                const hovClone = rightPanelClone.querySelector('#power-chart-hover');
                if (hovClone) hovClone.innerHTML = document.getElementById('power-chart-hover').innerHTML;
                const shellClone = rightPanelClone.querySelector('.chart-canvas-shell');
                if (shellClone && chartPng) {
                    shellClone.innerHTML = `<img src="${chartPng}" alt="Power Curves" style="width:100%; height:100%; object-fit:contain; display:block;">`;
                }
            }

            // Strip unchecked tabs & buttons from rightPanelClone
            const wantedIds = new Set(wantedTabs.map(t => t.id));
            rightPanelClone.querySelectorAll('.tab-btn').forEach(btn => {
                if (!wantedIds.has(btn.dataset.tab)) btn.remove();
            });
            rightPanelClone.querySelectorAll('.tab-content').forEach(tc => {
                if (!wantedIds.has(tc.id)) tc.remove();
            });
            rightPanelClone.querySelectorAll('#feed-filters .filter-btn').forEach((b, idx) => b.classList.toggle('active', idx === 0));
            rightPanelClone.querySelectorAll('#tech-filters .filter-btn').forEach((b, idx) => b.classList.toggle('active', idx === 0));
            const chartCtrl = rightPanelClone.querySelector('#power-chart-controls');
            if (chartCtrl) chartCtrl.remove();
            const vtZoomCtrl = rightPanelClone.querySelector('#visual-timeline-controls');
            if (vtZoomCtrl) vtZoomCtrl.remove();

            if (wantedTabs.length === 1) {
                const tg = rightPanelClone.querySelector('.tab-group');
                if (tg) tg.innerHTML = `<strong style="color:var(--teal); font-family:var(--font-display); font-size:1.08em;">${escapeHtml(wantedTabs[0].label)}</strong>`;
            }

            await inlineCloneImagesAsDataUrls(rightPanelClone);

            const curActiveSub = document.querySelector('.tab-content.active')?.id;
            const firstTabId = wantedIds.has(curActiveSub) ? curActiveSub : (wantedTabs[0]?.id || '');

            const playerLabel = player.empire_name && player.empire_name !== player.name
                ? `${player.name} (${player.empire_name})`
                : player.name;

            const snapYr = dateToExactYearInt(snapshotDate, baseYear);
            const fromYr = dateToExactYearInt(fromDate, baseYear);
            const toYr = dateToExactYearInt(toDate, baseYear);

            const badgeParts = [];
            if (includeSnapshot) {
                badgeParts.push(`<span class="date-pill">Snapshot: ${escapeHtml(snapshotDate)} (Year ${snapYr})</span>`);
            }
            if (wantedTabs.some(t => t.id !== 'tab-fleets')) {
                badgeParts.push(`<span class="match-tag-pill">Range: Year ${fromYr} → Year ${toYr} (${escapeHtml(fromDate)} – ${escapeHtml(toDate)})</span>`);
            }

            pageTitle = `${campName} — ${playerLabel}`;
            outFileName = `${safeFilenamePart(campName)}_${safeFilenamePart(player.name)}_Yr${fromYr}-Yr${toYr}.html`;

            let mainContentHtml = '';
            if (includeSnapshot && wantedTabs.length > 0) {
                mainContentHtml = `
                    <div class="main-view dashboard active">
                        <div class="panel empire-left-panel">${profileClone.innerHTML}</div>
                        <div class="panel empire-right-panel">${rightPanelClone.innerHTML}</div>
                    </div>
                `;
            } else if (includeSnapshot) {
                mainContentHtml = `<div class="panel" style="max-width:780px; margin:0 auto;">${profileClone.innerHTML}</div>`;
            } else {
                mainContentHtml = `<div class="panel" style="width:100%;">${rightPanelClone.innerHTML}</div>`;
            }

            bodyHtml = `
                <div class="dashboard-shell">
                    <div class="offline-banner">
                        <div>
                            <div class="brand-kicker">COLOSSEUM GAMES ARCHIVE · OFFLINE REPORT</div>
                            <h1 style="margin:2px 0 0 0; font-family:var(--font-display); font-size:1.5em;">${escapeHtml(campName)} — ${escapeHtml(playerLabel)}</h1>
                        </div>
                        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                            ${badgeParts.join('')}
                        </div>
                    </div>
                    ${mainContentHtml}
                </div>
                <div id="vt-tooltip" class="vt-tooltip"></div>
            `;

            const safeVtJson = JSON.stringify(offlineVtRegistry).replace(/<\/script>/gi, '<\\/script>');
            extraScript = `<script>
                const vtTickRegistry = ${safeVtJson};
                function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
                function rowColor(t){if(t==='empire')return'#d8b4fe';if(t==='mega')return'#67e8f9';if(t==='physics')return'#7dd3fc';if(t==='society')return'#6ee7b7';if(t==='engineering')return'#fdba74';return'#fb7185';}
                function switchLeftTab(tabId, btn){
                    document.querySelectorAll('.left-tab-pane').forEach(p=>p.classList.remove('active'));
                    document.querySelectorAll('.left-subtab-btn').forEach(b=>b.classList.remove('active'));
                    const p=document.getElementById(tabId); if(p)p.classList.add('active');
                    if(btn)btn.classList.add('active');
                }
                function switchSubTab(tabId, btn){
                    document.querySelectorAll('.tab-content').forEach(t=>t.classList.remove('active'));
                    document.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
                    const t=document.getElementById(tabId); if(t)t.classList.add('active');
                    if(btn)btn.classList.add('active');
                    const ff=document.getElementById('feed-filters'); if(ff)ff.style.display=(tabId==='tab-builds')?'flex':'none';
                    const tf=document.getElementById('tech-filters'); if(tf)tf.style.display=(tabId==='tab-techs')?'flex':'none';
                }
                function toggleFleet(h){const b=h.parentElement.querySelector('.fleet-body');if(b)b.classList.toggle('open');}
                function setFeedFilter(cat, btn){
                    document.querySelectorAll('#feed-filters .filter-btn').forEach(b=>b.classList.remove('active'));
                    if(btn)btn.classList.add('active');
                    document.querySelectorAll('#build-feed li').forEach(li=>{
                        const c=li.dataset.cat||''; const ep=li.dataset.ep==='1';
                        let show=true;
                        if(cat==='PLANET') show=(c==='PLANET');
                        else if(cat==='DIPLO') show=(c==='DIPLO');
                        else if(cat==='MEGA') show=(c==='MEGA');
                        else if(cat==='EDICT_POLICY') show=ep;
                        else if(cat==='EMPIRE') show=(c==='EMPIRE');
                        li.style.display=show?'':'none';
                    });
                }
                let offlineTechArea='ALL', offlineShowStart=false;
                function applyTechFilters(){
                    document.querySelectorAll('#tech-feed li').forEach(li=>{
                        if(!li.dataset.area) return;
                        const okArea=(offlineTechArea==='ALL'||li.dataset.area===offlineTechArea);
                        const okStart=(offlineShowStart||li.dataset.starting!=='1');
                        li.style.display=(okArea&&okStart)?'':'none';
                    });
                }
                function setTechFilter(area, btn){
                    offlineTechArea=area;
                    document.querySelectorAll('#tech-filters .filter-btn:not(#btn-starting-techs)').forEach(b=>b.classList.remove('active'));
                    if(btn)btn.classList.add('active');
                    applyTechFilters();
                }
                function toggleStartingTechs(btn){
                    offlineShowStart=!offlineShowStart;
                    if(btn)btn.classList.toggle('active', offlineShowStart);
                    applyTechFilters();
                }
                (function(){
                    if('${firstTabId}'){
                        const b=document.querySelector('.tab-btn[data-tab="${firstTabId}"]');
                        switchSubTab('${firstTabId}', b);
                    }
                    applyTechFilters();
                    const stage=document.getElementById('vt-stage'), tooltip=document.getElementById('vt-tooltip'), detailBar=document.getElementById('vt-detail-bar');
                    if(!stage||!tooltip||!detailBar) return;
                    function tipHtml(info){
                        const hCls=info.rowType&&info.rowType!=='planet'?'vt-tooltip-head '+info.rowType:'vt-tooltip-head';
                        const items=info.events.map(ev=>'<li>'+(ev.src?'<img class="game-icon" src="'+ev.src+'">':'')+'<span class="'+ev.cls+'">'+esc(ev.text)+'</span></li>').join('');
                        return '<div class="'+hCls+'"><span>'+esc(info.sourceName)+'</span><span class="vt-tooltip-date">Year '+Math.floor(info.elapsed)+' ('+esc(info.date)+')</span></div><ul>'+items+'</ul>';
                    }
                    function posTip(e){
                        const left=Math.min(e.clientX+14, window.innerWidth-(tooltip.offsetWidth||280)-12);
                        const top=Math.min(e.clientY+14, window.innerHeight-(tooltip.offsetHeight||90)-12);
                        tooltip.style.left=Math.max(8,left)+'px'; tooltip.style.top=Math.max(8,top)+'px';
                    }
                    stage.addEventListener('mouseover',e=>{
                        const node=e.target.closest('.vt-node'); if(!node)return;
                        const info=vtTickRegistry[parseInt(node.dataset.tickIdx,10)]; if(!info)return;
                        tooltip.innerHTML=tipHtml(info); tooltip.style.display='block'; posTip(e);
                    });
                    stage.addEventListener('mousemove',e=>{if(tooltip.style.display==='block')posTip(e);});
                    stage.addEventListener('mouseout',e=>{if(e.target.closest('.vt-node'))tooltip.style.display='none';});
                    stage.addEventListener('click',e=>{
                        const node=e.target.closest('.vt-node'); if(!node)return;
                        const info=vtTickRegistry[parseInt(node.dataset.tickIdx,10)]; if(!info)return;
                        stage.querySelectorAll('.vt-node.selected').forEach(el=>el.classList.remove('selected'));
                        node.classList.add('selected');
                        const items=info.events.map(ev=>'<span class="vt-detail-item">'+(ev.src?'<img class="game-icon" src="'+ev.src+'">':'')+'<span class="'+ev.cls+'">'+esc(ev.text)+'</span></span>').join(' <span style="color:var(--text-muted);">&middot;</span> ');
                        detailBar.innerHTML='<strong style="color:'+rowColor(info.rowType)+';">'+esc(info.sourceName)+'</strong> <span class="date-badge">['+esc(info.date)+' · Year '+Math.floor(info.elapsed)+']</span> '+items;
                    });
                })();
            <\/script>`;
        } else {
            const targetDate = document.getElementById('exp-other-date')?.value || globalDates[parseInt(savedSliderVal, 10)];
            if (activeMain.id !== 'view-map' && targetDate && globalDates.includes(targetDate)) {
                slider.value = globalDates.indexOf(targetDate);
                updateView(true);
            }
            const yr = dateToExactYearInt(targetDate, baseYear);

            if (activeMain.id === 'view-roster') {
                const rosterClone = document.getElementById('roster-grid').cloneNode(true);
                rosterClone.querySelectorAll('[onclick]').forEach(el => el.removeAttribute('onclick'));
                await inlineCloneImagesAsDataUrls(rosterClone);

                pageTitle = `${campName} — Match Roster (${targetDate})`;
                outFileName = `${safeFilenamePart(campName)}_Roster_Yr${yr}.html`;

                bodyHtml = `
                    <div class="dashboard-shell">
                        <div class="offline-banner">
                            <div>
                                <div class="brand-kicker">COLOSSEUM GAMES ARCHIVE · OFFLINE MATCH ROSTER</div>
                                <h1 style="margin:2px 0 0 0; font-family:var(--font-display); font-size:1.5em;">${escapeHtml(campName)} — Match Roster</h1>
                            </div>
                            <span class="date-pill">Date: ${escapeHtml(targetDate)} (Year ${yr})</span>
                        </div>
                        <div class="roster-panel">
                            <div class="roster-toolbar">
                                <strong class="panel-heading">Empires in Match</strong>
                                <input type="text" id="off-roster-search" placeholder="Filter roster..." oninput="filterOfflineRoster()">
                            </div>
                            <div class="roster-grid">${rosterClone.innerHTML}</div>
                        </div>
                    </div>
                `;
                extraScript = `<script>
                    function filterOfflineRoster(){
                        const q=(document.getElementById('off-roster-search')?.value||'').trim().toLowerCase();
                        document.querySelectorAll('.roster-card').forEach(c=>{
                            c.style.display=(!q||c.textContent.toLowerCase().includes(q))?'':'none';
                        });
                    }
                <\/script>`;
            } else if (activeMain.id === 'view-leaderboard') {
                const hiClone = document.getElementById('lb-highlights').cloneNode(true);
                hiClone.querySelectorAll('[onclick]').forEach(el => el.removeAttribute('onclick'));
                const tableClone = document.getElementById('lb-table').cloneNode(true);
                tableClone.querySelectorAll('[onclick]').forEach(el => el.removeAttribute('onclick'));
                await inlineCloneImagesAsDataUrls(tableClone);

                pageTitle = `${campName} — Leaderboard (${targetDate})`;
                outFileName = `${safeFilenamePart(campName)}_Leaderboard_Yr${yr}.html`;

                bodyHtml = `
                    <div class="dashboard-shell">
                        <div class="offline-banner">
                            <div>
                                <div class="brand-kicker">COLOSSEUM GAMES ARCHIVE · OFFLINE LEADERBOARD</div>
                                <h1 style="margin:2px 0 0 0; font-family:var(--font-display); font-size:1.5em;">${escapeHtml(campName)} — Galactic Standings</h1>
                            </div>
                            <span class="date-pill">Date: ${escapeHtml(targetDate)} (Year ${yr})</span>
                        </div>
                        <div class="leaderboard-wrap">
                            <div class="lb-highlights">${hiClone.innerHTML}</div>
                            <div class="leaderboard-panel">
                                <div class="lb-controls">
                                    <strong class="panel-heading">Standings (Click any column header to sort)</strong>
                                    <input type="text" id="off-lb-search" placeholder="Filter player or empire..." oninput="filterOfflineLb()">
                                </div>
                                <div class="table-scroll">${tableClone.outerHTML}</div>
                            </div>
                        </div>
                    </div>
                `;
                extraScript = `<script>
                    function filterOfflineLb(){
                        const q=(document.getElementById('off-lb-search')?.value||'').trim().toLowerCase();
                        document.querySelectorAll('#lb-tbody tr').forEach(tr=>{
                            tr.style.display=(!q||tr.textContent.toLowerCase().includes(q))?'':'none';
                        });
                    }
                    let sortCol=-1, sortAsc=false;
                    function parseNum(txt){const m=txt.replace(/,/g,'').match(/-?\\d+(\\.\\d+)?/); return m?parseFloat(m[0]):NaN;}
                    document.querySelectorAll('#lb-table thead th').forEach((th, idx)=>{
                        if(idx===0||idx===2) return;
                        th.style.cursor='pointer';
                        th.addEventListener('click', ()=>{
                            sortAsc=(sortCol===idx)?!sortAsc:(idx===1);
                            sortCol=idx;
                            const tbody=document.getElementById('lb-tbody');
                            const rows=Array.from(tbody.querySelectorAll('tr'));
                            rows.sort((a,b)=>{
                                const ta=a.children[idx]?.textContent.trim()||'';
                                const tb=b.children[idx]?.textContent.trim()||'';
                                if(idx===1) return sortAsc?ta.localeCompare(tb):tb.localeCompare(ta);
                                const na=parseNum(ta), nb=parseNum(tb);
                                return sortAsc?(na-nb):(nb-na);
                            });
                            rows.forEach((r,i)=>{
                                if(r.children[0]) r.children[0].textContent='#'+(i+1);
                                tbody.appendChild(r);
                            });
                        });
                    });
                <\/script>`;
            } else if (activeMain.id === 'view-notifications') {
                const feedClone = document.getElementById('notif-feed').cloneNode(true);
                feedClone.querySelectorAll('.notif-players').forEach(el => el.remove());
                await inlineCloneImagesAsDataUrls(feedClone);

                pageTitle = `${campName} — Match Alerts (${targetDate})`;
                outFileName = `${safeFilenamePart(campName)}_Alerts_Yr${yr}.html`;

                bodyHtml = `
                    <div class="dashboard-shell">
                        <div class="offline-banner">
                            <div>
                                <div class="brand-kicker">COLOSSEUM GAMES ARCHIVE · OFFLINE ALERTS LOG</div>
                                <h1 style="margin:2px 0 0 0; font-family:var(--font-display); font-size:1.5em;">${escapeHtml(campName)} — Match Alerts</h1>
                            </div>
                            <span class="date-pill">Up to ${escapeHtml(targetDate)} (Year ${yr})</span>
                        </div>
                        <div class="notif-panel">
                            <div class="notif-toolbar">
                                <span id="off-notif-count" class="muted-note"></span>
                                <input type="text" id="off-notif-search" placeholder="Search alerts..." oninput="filterOfflineNotifs()">
                            </div>
                            <div class="notif-feed">${feedClone.innerHTML}</div>
                        </div>
                    </div>
                `;
                extraScript = `<script>
                    function filterOfflineNotifs(){
                        const q=(document.getElementById('off-notif-search')?.value||'').trim().toLowerCase();
                        const cards=Array.from(document.querySelectorAll('.notif-card'));
                        let vis=0;
                        cards.forEach(c=>{const ok=!q||c.textContent.toLowerCase().includes(q); c.style.display=ok?'':'none'; if(ok)vis++;});
                        const lbl=document.getElementById('off-notif-count');
                        if(lbl) lbl.textContent=vis+' / '+cards.length+' alerts';
                    }
                    filterOfflineNotifs();
                <\/script>`;
            } else if (activeMain.id === 'view-ideologies') {
                const gridClone = document.getElementById('ideo-grid').cloneNode(true);
                gridClone.querySelectorAll('[onclick]').forEach(el => el.removeAttribute('onclick'));
                await inlineCloneImagesAsDataUrls(gridClone);

                pageTitle = `${campName} — Ideologies (${targetDate})`;
                outFileName = `${safeFilenamePart(campName)}_Ideologies_Yr${yr}.html`;

                bodyHtml = `
                    <div class="dashboard-shell">
                        <div class="offline-banner">
                            <div>
                                <div class="brand-kicker">COLOSSEUM GAMES ARCHIVE · OFFLINE IDEOLOGIES</div>
                                <h1 style="margin:2px 0 0 0; font-family:var(--font-display); font-size:1.5em;">${escapeHtml(campName)} — Galactic Ideologies</h1>
                            </div>
                            <span class="date-pill">Date: ${escapeHtml(targetDate)} (Year ${yr})</span>
                        </div>
                        <div class="ideologies-panel">
                            <div class="ideo-toolbar">
                                <strong class="panel-heading gold">Active Galactic Ideologies</strong>
                                <input type="text" id="off-ideo-search" placeholder="Filter ideologies..." oninput="filterOfflineIdeos()">
                            </div>
                            <div class="ideo-grid">${gridClone.innerHTML}</div>
                        </div>
                    </div>
                `;
                extraScript = `<script>
                    function filterOfflineIdeos(){
                        const q=(document.getElementById('off-ideo-search')?.value||'').trim().toLowerCase();
                        document.querySelectorAll('.ideo-card').forEach(c=>{
                            c.style.display=(!q||c.textContent.toLowerCase().includes(q))?'':'none';
                        });
                    }
                <\/script>`;
            } else if (activeMain.id === 'view-map') {
                const mapPng = GalaxySpawnMap.getSnapshotDataUrl();
                const legendHtml = document.getElementById('map-legend-block').innerHTML;
                const conflictHtml = document.getElementById('map-conflict-summary').innerHTML;
                const summaryText = document.getElementById('map-summary-badge').textContent;

                pageTitle = `${campName} — Galaxy & Spawn Map`;
                outFileName = `${safeFilenamePart(campName)}_Galaxy_Map.html`;

                bodyHtml = `
                    <div class="dashboard-shell">
                        <div class="offline-banner">
                            <div>
                                <div class="brand-kicker">COLOSSEUM GAMES ARCHIVE · GALAXY MAP</div>
                                <h1 style="margin:2px 0 0 0; font-family:var(--font-display); font-size:1.5em;">${escapeHtml(campName)} — Galaxy &amp; Spawn Map</h1>
                            </div>
                            <span class="date-pill">${escapeHtml(summaryText)}</span>
                        </div>
                        <div style="display:flex; gap:20px; align-items:flex-start; flex-wrap:wrap;">
                            <div style="flex:1; min-width:520px;">
                                <img src="${mapPng}" style="width:100%; height:auto; display:block; border-radius:10px; border:1px solid var(--border);">
                            </div>
                            <div class="map-sidebar" style="max-height:none; overflow:visible;">
                                <div>${legendHtml}</div>
                                <div>${conflictHtml}</div>
                            </div>
                        </div>
                    </div>
                `;
            }
        }

        const standaloneHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(pageTitle)}</title>
<style>
${styles}
.offline-banner {
    display: flex; justify-content: space-between; align-items: center; gap: 14px; flex-wrap: wrap;
    background: var(--bg-panel); border: 1px solid var(--border-strong); border-radius: var(--radius-md);
    padding: 16px 20px; box-shadow: var(--shadow-panel);
}
</style>
</head>
<body>
<div class="bg-backdrop" aria-hidden="true"></div>
${bodyHtml}
<div style="margin:12px 24px 28px; font-size:0.78em; color:#6c7f99; text-align:right;">Exported from Colosseum Games Archive (Offline Interactive Snapshot)</div>
${extraScript}
</body>
</html>`;

        downloadBlob(new Blob([standaloneHtml], { type: 'text/html;charset=utf-8' }), outFileName);
        closeExportModal();
        showToast(`Saved ${outFileName}`);
    } finally {
        slider.value = savedSliderVal;
        feedFilter = savedFeedFilter;
        techFilter = savedTechFilter;
        showStartingTechs = savedShowStarting;
        updateView(true);
        confirmBtn.innerHTML = origBtnHtml;
        confirmBtn.disabled = false;
    }
}

// --- NAVIGATION & TAB SWITCHING ---
function switchMainView(viewId, btn) {
    document.querySelectorAll('.main-view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.main-nav-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(viewId).classList.add('active');
    if (btn) btn.classList.add('active');

    if (viewId === 'view-roster') {
        renderMatchRoster();
        updateNotifBadge(globalDates[parseInt(document.getElementById('timeline-slider').value, 10)] || '');
        updateIdeoBadge(globalDates[parseInt(document.getElementById('timeline-slider').value, 10)] || '');
    } else if (viewId === 'view-notifications') {
        renderNotifications();
        updateNotifBadge(globalDates[parseInt(document.getElementById('timeline-slider').value, 10)] || '');
    } else if (viewId === 'view-ideologies') {
        renderIdeologies();
    } else if (viewId === 'view-map') {
        requestAnimationFrame(() => GalaxySpawnMap.resizeAndFit());
    } else {
        updateView(true);
    }
}

function jumpToPlayer(pid) {
    const sel = document.getElementById('player-select');
    if (sel && timelineData && timelineData.players[pid]) {
        sel.value = pid;
        switchMainView('view-empire', document.getElementById('nav-empire-btn'));
        window.scrollTo(0, 0);
    }
}

function switchLeftTab(tabId, btn) {
    document.querySelectorAll('.left-tab-pane').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.left-subtab-btn').forEach(b => b.classList.remove('active'));
    const pane = document.getElementById(tabId);
    if (pane) pane.classList.add('active');
    if (btn) btn.classList.add('active');
}

function switchSubTab(tabId, btn) {
    document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.getElementById(tabId).classList.add('active');
    if (btn) btn.classList.add('active');

    document.getElementById('feed-filters').style.display = (tabId === 'tab-builds') ? 'flex' : 'none';
    document.getElementById('visual-timeline-controls').style.display = (tabId === 'tab-visual-timeline') ? 'flex' : 'none';
    document.getElementById('power-chart-controls').style.display = (tabId === 'tab-power-chart') ? 'flex' : 'none';
    document.getElementById('tech-filters').style.display = (tabId === 'tab-techs') ? 'flex' : 'none';

    if (tabId === 'tab-visual-timeline' || tabId === 'tab-power-chart') {
        requestAnimationFrame(() => updateView(true));
    }
}

function setFeedFilter(f, btn) {
    feedFilter = f;
    document.querySelectorAll('#feed-filters .filter-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    updateView(true);
}

function setTechFilter(f, btn) {
    techFilter = f;
    document.querySelectorAll('#tech-filters .filter-btn:not(#btn-starting-techs)').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    updateView(true);
}

function toggleStartingTechs(btn) {
    showStartingTechs = !showStartingTechs;
    btn.classList.toggle('active', showStartingTechs);
    updateView(true);
}

function toggleLbActiveOnly(btn) {
    lbActiveOnly = !lbActiveOnly;
    btn.classList.toggle('active', lbActiveOnly);
    renderLeaderboard();
}

function setLbSort(key) {
    if (lbSortKey === key) {
        lbSortAsc = !lbSortAsc;
    } else {
        lbSortKey = key;
        lbSortAsc = (key === 'name');
    }
    renderLeaderboard();
}

function toggleFleet(header, fleetName) {
    const body = header.parentElement.querySelector('.fleet-body');
    if (!body) return;
    const isOpen = body.classList.toggle('open');
    if (!isOpen) closedFleetNames.add(fleetName);
    else closedFleetNames.delete(fleetName);
}

// --- DASHBOARD INITIALIZATION & CATALOG RESOLVERS ---
function initializeDashboard() {
    const playerSelect = document.getElementById('player-select');
    const slider = document.getElementById('timeline-slider');
    playerSelect.innerHTML = "";

    const dateSet = new Set();
    const entries = Object.entries(timelineData.players || {})
        .filter(([, p]) => {
            const n = (p.name || '').trim();
            return n && !n.startsWith('Ai Empire') && !n.startsWith('Defeated Player');
        })
        .sort((a, b) => (a[1].name || '').trim().localeCompare((b[1].name || '').trim()));

    for (const [pid, p] of entries) {
        (p.stats_history || []).forEach(stat => dateSet.add(stat.date));
        playerSelect.innerHTML += `<option value="${escapeHtml(pid)}">${escapeHtml(p.name)}</option>`;
    }

    globalDates = Array.from(dateSet).sort();
    slider.max = Math.max(0, globalDates.length - 1);
    slider.value = Math.max(0, globalDates.length - 1);

    // Default to #1 player on final date
    const lastDate = globalDates[globalDates.length - 1] || '';
    let bestPid = entries[0]?.[0];
    let bestPower = -1;
    for (const [pid, p] of entries) {
        const lastStat = (p.stats_history || []).filter(s => s.date <= lastDate).pop();
        if (lastStat && isEmpireAliveAt(lastStat) && (lastStat.military_power || 0) > bestPower) {
            bestPower = lastStat.military_power || 0;
            bestPid = pid;
        }
    }
    if (bestPid) playerSelect.value = bestPid;

    slider.oninput = () => {
        stopTimelinePlayback();
        updateView(false);
    };
    playerSelect.onchange = () => {
        vtSelectedKey = null;
        chartHoverIdx = -1;
        document.getElementById('vt-detail-bar').innerHTML =
            `<span class="muted-note">Hover over any icon to inspect builds, blockers, edicts, policies, diplomacy, or techs — click to pin here.</span>`;
        updateView(false);
    };

    updateView(false);
}

function resolveCatalogRef(catalogKey, refIdx, inlineVal, fallbackVal) {
    if (inlineVal !== undefined && inlineVal !== null) return inlineVal;
    if (refIdx !== undefined && refIdx !== null && timelineData && Array.isArray(timelineData[catalogKey])) {
        const val = timelineData[catalogKey][refIdx];
        if (val !== undefined) return val;
    }
    return fallbackVal;
}
function getStatPolicies(stat) { return resolveCatalogRef('policy_catalog', stat?.policies_ref, stat?.policies, []); }
function getStatEdicts(stat) { return resolveCatalogRef('edict_catalog', stat?.edicts_ref, stat?.edicts, []); }
function getStatTraits(stat) { return resolveCatalogRef('trait_catalog', stat?.traits_ref, stat?.traits, []); }
function getStatEthics(stat) { return resolveCatalogRef('ethics_catalog', stat?.ethics_ref, stat?.ethics, []); }
function getStatCivics(stat) { return resolveCatalogRef('civics_catalog', stat?.civics_ref, stat?.civics, []); }
function getStatMegas(stat) { return resolveCatalogRef('mega_catalog', stat?.megas_ref, stat?.megastructures, []); }
function getStatDiplo(stat) { return resolveCatalogRef('diplo_catalog', stat?.diplo_ref, stat?.diplomacy, null); }
function getStatIdeology(stat) { return resolveCatalogRef('ideology_catalog', stat?.ideology_ref, stat?.ideology, null); }
function getStatFleets(stat) { return resolveCatalogRef('fleet_catalog', stat?.fleets_ref, stat?.fleets, []); }

function resolveFleetTemplate(g) {
    if (!g) return g;
    if (g.d !== undefined && timelineData && Array.isArray(timelineData.design_catalog)) {
        const base = timelineData.design_catalog[g.d];
        if (base) return { ...base, count: g.count };
    }
    return g;
}

function renderWeaponTile(name, iconPath, badge, count) {
    const resolvedIcon = iconPath || getIconPath(name);
    const tooltip = `${name}${badge ? ` [${badge}]` : ''} ×${count}`;
    const imgHtml = resolvedIcon
        ? `<img data-dds="${escapeHtml(resolvedIcon)}" alt="${escapeHtml(name)}">`
        : `<span class="tile-fallback">${escapeHtml(name)}</span>`;
    const badgeHtml = badge ? `<span class="tile-size ${escapeHtml(badge)}">${escapeHtml(badge)}</span>` : '';
    return `<div class="weapon-tile" title="${escapeHtml(tooltip)}">
        ${imgHtml}
        ${badgeHtml}
        <span class="tile-count">×${count}</span>
    </div>`;
}

function renderTemplateGroup(rawGroup) {
    const g = resolveFleetTemplate(rawGroup);
    if (!g.sections) {
        const compHtml = (g.components || []).map(c => `<span class="core-chip">${escapeHtml(c)}</span>`).join('');
        return `<div class="ship-group">
            <div class="ship-group-title"><strong>${g.count}x</strong> ${escapeHtml(g.size)} <span style="color:var(--text-muted);">(${escapeHtml(g.design)})</span></div>
            <div>${compHtml}</div>
        </div>`;
    }

    let cardsHtml = g.sections.map(sec => {
        const wHtml = sec.weapons.length > 0
            ? `<div class="tile-list">${sec.weapons.map(w => renderWeaponTile(w.name, w.icon, w.size, w.count)).join('')}</div>`
            : `<div style="color:var(--text-muted); font-size:0.8em;">No weapons</div>`;
        return `<div class="sec-card">
            <div class="sec-title">${escapeHtml(sec.name)}</div>
            ${wHtml}
        </div>`;
    }).join('');

    const renderDefCard = (title, items, badge) => {
        if (!items || items.length === 0) return '';
        const tiles = items.map(it => renderWeaponTile(it.name, it.icon, badge, it.count)).join('');
        return `<div class="sec-card">
            <div class="sec-title">${escapeHtml(title)}</div>
            <div class="tile-list">${tiles}</div>
        </div>`;
    };

    cardsHtml += renderDefCard("Auxiliaries", g.auxiliaries, "A");
    cardsHtml += renderDefCard("Armor", g.armor, "");
    cardsHtml += renderDefCard("Shields", g.shields, "");

    const coreHtml = (g.required && g.required.length > 0)
        ? `<div class="core-line">Core Systems: ${g.required.map(r => {
            const rName = typeof r === 'string' ? r : r.name;
            const rIcon = (typeof r === 'object' && r.icon) ? r.icon : getIconPath(rName);
            const iconImg = rIcon ? `<img data-dds="${escapeHtml(rIcon)}" alt="">` : '';
            return `<span class="core-chip">${iconImg}${escapeHtml(rName)}</span>`;
        }).join('')}</div>`
        : '';

    return `<div class="ship-group">
        <div class="ship-group-title"><strong>${g.count}x</strong> ${escapeHtml(g.size)} &middot; <span style="color:var(--cyan);">${escapeHtml(g.design)}</span> <span style="color:var(--text-muted); font-size:0.85em;">(components per ship)</span></div>
        <div class="template-grid">${cardsHtml}</div>
        ${coreHtml}
    </div>`;
}

function renderChip(label, extraClass = '', prefix = '', explicitIcon = '') {
    const icon = explicitIcon || getIconPath(label);
    const imgHtml = icon ? `<img data-dds="${escapeHtml(icon)}" alt="">` : '';
    return `<span class="chip ${extraClass}">${imgHtml}${escapeHtml(prefix)}${escapeHtml(label)}</span>`;
}

function isEmpireAliveAt(stat) {
    if (!stat) return false;
    if (stat.alive !== undefined) return stat.alive;
    return (stat.owned_planets || 0) > 0 || (stat.military_power || 0) > 0;
}

// --- EMPIRE LEFT SUB-SECTIONS ---
function renderEmpireMegastructures(megas, alive) {
    const box = document.getElementById('emp-megastructures');
    const tabBtn = document.getElementById('btn-left-megas');
    const list = (alive && Array.isArray(megas)) ? megas : [];
    if (tabBtn) {
        tabBtn.textContent = list.length > 0 ? `Megastructures (${list.length})` : 'Megastructures';
    }
    if (!box) return;
    if (list.length === 0) {
        box.innerHTML = `<div style="padding:20px; text-align:center; color:var(--text-muted);">No megastructures or kilostructures owned at this date.</div>`;
        return;
    }
    box.innerHTML = list.map(m => {
        const ruinedCls = m.is_ruined ? ' ruined' : '';
        const iconPath = m.icon || getIconPath(m.type_key) || getIconPath(m.base_key) || '/gfx/interface/icons/planet.dds';
        const stageHtml = m.stage_label ? `<span class="mega-stage-badge">${escapeHtml(m.stage_label)}</span>` : '';
        const ocHtml = m.overclock ? `<span class="mega-oc-badge">Overclock: ${escapeHtml(m.overclock)}</span>` : '';
        let upgHtml = '';
        if (m.upgrade_to_key) {
            const targetLbl = m.upgrade_stage_label || m.upgrade_to || m.upgrade_to_key;
            const progStr = m.upgrade_progress ? ` (${formatNum(m.upgrade_progress)})` : '';
            const haltStr = m.upgrade_halted ? ' [Halted]' : '';
            upgHtml = `<span class="mega-upg">⬆ Upgrading → ${escapeHtml(targetLbl)}${progStr}${haltStr}</span>`;
        }
        return `
            <div class="mega-card${ruinedCls}">
                <img data-dds="${escapeHtml(iconPath)}" alt="">
                <div class="mega-info">
                    <div class="mega-top">
                        <span class="mega-name">${escapeHtml(m.name || m.base_name)}</span>
                        ${stageHtml}
                        ${ocHtml}
                    </div>
                    <div class="mega-meta">
                        <span class="mega-sys">System: <strong>${escapeHtml(m.system || 'Unknown')}</strong></span>
                        ${upgHtml}
                    </div>
                </div>
            </div>
        `;
    }).join('');
    hydrateDdsImages(box);
}

// --- IDEOLOGIES ---
function getIdeologiesSnapshotAt(currentDate) {
    if (!timelineData || !timelineData.ideologies_history) {
        return { num_potential_followers: null, ideologies: [] };
    }
    const hist = timelineData.ideologies_history;
    if (hist[currentDate]) return hist[currentDate];
    const keys = Object.keys(hist).filter(d => !currentDate || d <= currentDate).sort();
    if (!keys.length) return { num_potential_followers: null, ideologies: [] };
    return hist[keys[keys.length - 1]] || { num_potential_followers: null, ideologies: [] };
}

function formatPctRatio(ratio, digits = 1) {
    if (ratio === null || ratio === undefined || Number.isNaN(Number(ratio))) return '—';
    return `${(Number(ratio) * 100).toFixed(digits)}%`;
}

function formatMultRatio(mult) {
    if (mult === null || mult === undefined || Number.isNaN(Number(mult))) return '—';
    return `${(Number(mult) * 100).toFixed(1)}%`;
}

function renderTenetPills(tenets) {
    if (!tenets || !tenets.length) {
        return `<span style="color:var(--text-muted); font-size:0.84em;">No tenets codified yet.</span>`;
    }
    return tenets.map(t => {
        const iconPath = t.icon || getIconPath(t.type_key) || '/gfx/interface/icons/tenets/tenet_unknown.dds';
        const tierNum = t.tier || 1;
        const cdTip = t.cooldown ? ` | Cooldown: ${t.cooldown}` : '';
        return `<span class="tenet-pill" title="${escapeHtml(t.name)} (Tier ${tierNum})${escapeHtml(cdTip)}">
            <img data-dds="${escapeHtml(iconPath)}" alt="">
            <span>${escapeHtml(t.name)}</span>
            <span class="tenet-tier">T${tierNum}</span>
        </span>`;
    }).join('');
}

function renderEmpireIdeology(ideo, alive) {
    const sec = document.getElementById('emp-ideology-section');
    const box = document.getElementById('emp-ideology');
    if (!sec || !box) return;
    if (!alive || !ideo) {
        sec.style.display = 'none';
        box.innerHTML = '';
        return;
    }
    sec.style.display = 'block';
    const iconPath = ideo.icon || getIconPath(ideo.ethic_key) || '/gfx/interface/ideologies/ideology.dds';
    const roleBadge = ideo.is_leader
        ? `<span class="ideo-role-badge leader"><img data-dds="/gfx/interface/ideologies/custodian_crown.dds" alt=""> Leader</span>`
        : `<span class="ideo-role-badge member">Member</span>`;

    const metrics = [];
    if (ideo.galaxy_strength !== null && ideo.galaxy_strength !== undefined) {
        metrics.push(`<span>Galactic Strength: <strong style="color:#fcd34d;">${formatPctRatio(ideo.galaxy_strength)}</strong> (#${ideo.rank || 1})</span>`);
    }
    if (!ideo.is_leader && ideo.leader_name) {
        metrics.push(`<span>Leader: <strong>${escapeHtml(ideo.leader_name)}</strong></span>`);
    }
    if (ideo.strength_mult !== null && ideo.strength_mult !== undefined) {
        metrics.push(`<span>Strength Mult: <strong>${formatMultRatio(ideo.strength_mult)}</strong></span>`);
    }
    if (ideo.total_pops !== null && ideo.total_pops !== undefined) {
        metrics.push(`<span>Ideological Pops: <strong>${formatNum(ideo.total_pops)}</strong></span>`);
    }
    if (ideo.pops_under_reach !== null && ideo.pops_under_reach !== undefined) {
        metrics.push(`<span>Pops Under Reach: <strong>${formatNum(ideo.pops_under_reach)}</strong></span>`);
    }
    if (ideo.faction_support_power !== null && ideo.faction_support_power !== undefined) {
        const pctPart = (ideo.faction_support_pct !== null && ideo.faction_support_pct !== undefined)
            ? ` (${formatPctRatio(ideo.faction_support_pct, 0)})` : '';
        metrics.push(`<span>Faction Support: <strong>${formatNum(ideo.faction_support_power)}${pctPart}</strong></span>`);
    }
    if (ideo.emitters_count > 0) {
        metrics.push(`<span>Emitters: <strong>${ideo.emitters_count}</strong>${ideo.max_reach ? ` (reach ${formatNum(ideo.max_reach)})` : ''}</span>`);
    }

    box.innerHTML = `
        <div class="emp-ideo-card">
            <div class="emp-ideo-head">
                <img data-dds="${escapeHtml(iconPath)}" alt="">
                <span class="emp-ideo-name">${escapeHtml(ideo.name)}</span>
                <span class="ideo-type-tag">${escapeHtml(ideo.type || 'Ideology')}</span>
                ${roleBadge}
            </div>
            ${metrics.length ? `<div class="ideo-metrics-inline">${metrics.join('')}</div>` : ''}
            <div class="tenet-list">${renderTenetPills(ideo.tenets)}</div>
        </div>
    `;
    hydrateDdsImages(box);
}

function updateIdeoBadge(currentDate) {
    const badge = document.getElementById('ideo-nav-badge');
    if (!badge || !timelineData) return;
    const snap = getIdeologiesSnapshotAt(currentDate);
    badge.textContent = String((snap.ideologies || []).length);
}

function renderIdeologies() {
    const grid = document.getElementById('ideo-grid');
    if (!grid || !timelineData) return;

    const slider = document.getElementById('timeline-slider');
    const currentDate = globalDates[parseInt(slider.value, 10)] || '';
    const snap = getIdeologiesSnapshotAt(currentDate);
    const allIdeos = snap.ideologies || [];
    const query = (document.getElementById('ideo-search')?.value || '').trim().toLowerCase();

    const filtered = query ? allIdeos.filter(ideo => {
        const parts = [
            ideo.name, ideo.type, ideo.leader_name,
            ...(ideo.members || []).map(m => `${m.name} ${m.empire_name || ''}`),
            ...(ideo.tenets || []).map(t => t.name)
        ].join(' ').toLowerCase();
        return parts.includes(query);
    }) : allIdeos;

    const countLbl = document.getElementById('ideo-count-label');
    if (countLbl) {
        countLbl.textContent = `${filtered.length} / ${allIdeos.length} active ${allIdeos.length === 1 ? 'ideology' : 'ideologies'}`;
    }
    const poolLbl = document.getElementById('ideo-pool-label');
    if (poolLbl) {
        poolLbl.textContent = (snap.num_potential_followers !== null && snap.num_potential_followers !== undefined)
            ? `Galaxy Potential Followers: ${formatNum(snap.num_potential_followers)}`
            : '';
    }

    if (filtered.length === 0) {
        grid.innerHTML = `<div style="padding:36px; text-align:center; color:var(--text-muted);">
            ${allIdeos.length === 0
                ? `No active ideologies recorded at ${escapeHtml(currentDate || 'this date')}.`
                : `No ideologies matching "${escapeHtml(query)}".`}
        </div>`;
        return;
    }

    const renderCountryName = c => {
        const sub = c.empire_name ? ` <span style="color:var(--text-muted); font-size:0.86em;">(${escapeHtml(c.empire_name)})</span>` : '';
        if (c.is_player) {
            return `<a class="ideo-country-link" onclick="jumpToPlayer('${escapeHtml(c.id)}')" title="Inspect ${escapeHtml(c.name)}">${escapeHtml(c.name)}</a>${sub}`;
        }
        return `<strong style="color:var(--text-primary);">${escapeHtml(c.name)}</strong>${sub}`;
    };

    grid.innerHTML = filtered.map(ideo => {
        const iconPath = ideo.icon || getIconPath(ideo.ethic_key) || '/gfx/interface/ideologies/ideology.dds';
        const galStr = formatPctRatio(ideo.galaxy_strength);
        const ldr = ideo.leader;
        const members = ideo.members || [];

        let leaderHtml = `<div style="color:var(--text-muted); font-size:0.86em;">No active custodian recorded.</div>`;
        if (ldr) {
            const ldrSupportStr = (ldr.faction_support_power !== null && ldr.faction_support_power !== undefined)
                ? `${formatNum(ldr.faction_support_power)}${ldr.faction_support_pct !== null && ldr.faction_support_pct !== undefined ? ` (${formatPctRatio(ldr.faction_support_pct, 0)})` : ''}`
                : '—';
            const ldrEmittersStr = ldr.emitters_count > 0
                ? `${ldr.emitters_count}${ldr.max_reach ? ` · ${formatNum(ldr.max_reach)}` : ''}`
                : '—';

            leaderHtml = `
                <div class="ideo-leader-box">
                    <div class="ideo-country-ident">
                        <span class="ideo-role-badge leader"><img data-dds="/gfx/interface/ideologies/custodian_crown.dds" alt=""> Leader</span>
                        ${renderCountryName(ldr)}
                    </div>
                    <div class="ideo-country-stats">
                        <div class="ideo-stat-cell"><span class="ideo-stat-lbl">Galactic Str</span><span class="ideo-stat-val hi">${formatPctRatio(ldr.galaxy_strength)}</span></div>
                        <div class="ideo-stat-cell"><span class="ideo-stat-lbl">Str Mult</span><span class="ideo-stat-val">${formatMultRatio(ldr.strength_mult)}</span></div>
                        <div class="ideo-stat-cell"><span class="ideo-stat-lbl">Pops in Reach</span><span class="ideo-stat-val">${ldr.pops_under_reach !== null && ldr.pops_under_reach !== undefined ? formatNum(ldr.pops_under_reach) : '—'}</span></div>
                        <div class="ideo-stat-cell"><span class="ideo-stat-lbl">Eligible Pops</span><span class="ideo-stat-val">${ldr.potential_followers !== null && ldr.potential_followers !== undefined ? formatNum(ldr.potential_followers) : (ldr.total_pops !== null && ldr.total_pops !== undefined ? formatNum(ldr.total_pops) : '—')}</span></div>
                        <div class="ideo-stat-cell"><span class="ideo-stat-lbl">Faction Support</span><span class="ideo-stat-val">${ldrSupportStr}</span></div>
                        <div class="ideo-stat-cell"><span class="ideo-stat-lbl">Emitters</span><span class="ideo-stat-val">${ldrEmittersStr}</span></div>
                    </div>
                </div>
            `;
        }

        let membersHtml = `<div style="color:var(--text-muted); font-size:0.85em; padding:4px 2px;">No additional adopting member empires yet.</div>`;
        if (members.length > 0) {
            const rowsHtml = members.map(m => {
                const supStr = (m.faction_support_power !== null && m.faction_support_power !== undefined)
                    ? `${formatNum(m.faction_support_power)}${m.faction_support_pct !== null && m.faction_support_pct !== undefined ? ` (${formatPctRatio(m.faction_support_pct, 0)})` : ''}`
                    : '—';
                const emStr = m.emitters_count > 0 ? `${m.emitters_count}${m.max_reach ? ` (${formatNum(m.max_reach)})` : ''}` : '—';
                return `<tr>
                    <td>${renderCountryName(m)}</td>
                    <td class="num">${formatMultRatio(m.strength_mult)}</td>
                    <td class="num">${m.total_pops !== null && m.total_pops !== undefined ? formatNum(m.total_pops) : '—'}</td>
                    <td class="num">${m.pops_under_reach !== null && m.pops_under_reach !== undefined ? formatNum(m.pops_under_reach) : '—'}</td>
                    <td class="num">${supStr}</td>
                    <td class="num">${emStr}</td>
                </tr>`;
            }).join('');

            membersHtml = `
                <table class="ideo-members-table">
                    <thead>
                        <tr>
                            <th>Adopting Member</th>
                            <th class="num">Strength Mult</th>
                            <th class="num">Ideological Pops</th>
                            <th class="num">Pops in Reach</th>
                            <th class="num">Faction Support</th>
                            <th class="num">Emitters</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            `;
        }

        return `
            <div class="ideo-card">
                <div class="ideo-card-header">
                    <div class="ideo-title-wrap">
                        <span class="ideo-rank-pill">#${ideo.rank || 1}</span>
                        <img data-dds="${escapeHtml(iconPath)}" alt="">
                        <span class="ideo-card-name">${escapeHtml(ideo.name)}</span>
                        <span class="ideo-type-tag">${escapeHtml(ideo.type || 'Ideology')}</span>
                    </div>
                    <div class="ideo-summary-pills">
                        <span class="ideo-strength-pill">Strength: ${galStr}</span>
                        <span class="ideo-meta-pill">${ideo.member_count || (members.length + (ldr ? 1 : 0))} Empire${(ideo.member_count || 0) === 1 ? '' : 's'}</span>
                        ${ideo.systems_in_reach ? `<span class="ideo-meta-pill">${formatNum(ideo.systems_in_reach)} Systems in Reach</span>` : ''}
                    </div>
                </div>
                <div>
                    <div class="ideo-subhead">Tenets (${(ideo.tenets || []).length})</div>
                    <div class="tenet-list">${renderTenetPills(ideo.tenets)}</div>
                </div>
                <div>
                    <div class="ideo-subhead">Leader (Custodian) Strength</div>
                    ${leaderHtml}
                </div>
                <div>
                    <div class="ideo-subhead">Member Strength (${members.length})</div>
                    ${membersHtml}
                </div>
            </div>
        `;
    }).join('');

    hydrateDdsImages(grid);
}

function renderEmpireDiplomacy(diplo, alive) {
    const box = document.getElementById('emp-diplomacy');
    if (!box) return;
    if (!alive || !diplo) {
        box.innerHTML = `<span class="muted-note">No active diplomatic treaties or wars.</span>`;
        return;
    }

    const chips = [];
    (diplo.wars || []).forEach(w => {
        const opp = (w.opponents || []).join(', ');
        const wg = w.war_goal ? ` · ${w.war_goal}` : '';
        chips.push(`<span class="chip war-chip" title="${escapeHtml(w.name)}${escapeHtml(wg)}">
            <img data-dds="/gfx/interface/icons/diplomacy/diplomacy_war.dds" alt="">
            War (${escapeHtml(w.role)}): vs ${escapeHtml(opp || w.name)}
        </span>`);
    });

    if (diplo.federation) {
        const f = diplo.federation;
        const leadTag = f.is_leader ? ' ★' : '';
        const membersTip = (f.members || []).length ? `Members: ${f.members.join(', ')}` : '';
        chips.push(`<span class="chip fed-chip" title="${escapeHtml(f.type)} | ${escapeHtml(membersTip)}">
            <img data-dds="/gfx/interface/icons/diplomacy/diplomacy_federation.dds" alt="">
            Fed: ${escapeHtml(f.name)} (${escapeHtml(f.type)})${leadTag}
        </span>`);
    }

    (diplo.defensive_pacts || []).forEach(partner => {
        chips.push(`<span class="chip pact-chip">
            <img data-dds="/gfx/interface/icons/diplomacy/diplomacy_defensive_pact.dds" alt="">
            Def. Pact: ${escapeHtml(partner)}
        </span>`);
    });

    (diplo.non_aggression_pacts || []).forEach(partner => {
        chips.push(`<span class="chip pact-chip">
            <img data-dds="/gfx/interface/icons/diplomacy/diplomacy_non_aggression_pact.dds" alt="">
            NAP: ${escapeHtml(partner)}
        </span>`);
    });

    (diplo.research_agreements || []).forEach(partner => {
        chips.push(`<span class="chip treaty-chip">
            <img data-dds="/gfx/interface/icons/diplomacy/diplomacy_research_agreement.dds" alt="">
            Research: ${escapeHtml(partner)}
        </span>`);
    });

    (diplo.commercial_pacts || []).forEach(partner => {
        chips.push(`<span class="chip treaty-chip">
            <img data-dds="/gfx/interface/icons/diplomacy/diplomacy_commercial_pact.dds" alt="">
            Commercial: ${escapeHtml(partner)}
        </span>`);
    });

    (diplo.migration_treaties || []).forEach(partner => {
        chips.push(`<span class="chip treaty-chip">
            <img data-dds="/gfx/interface/icons/diplomacy/diplomacy_migration_pact.dds" alt="">
            Migration: ${escapeHtml(partner)}
        </span>`);
    });

    box.innerHTML = chips.length ? chips.join('') : `<span class="muted-note">No active wars, federation, or bilateral pacts.</span>`;
    hydrateDdsImages(box);
}

function renderEmpireEdictsAndPolicies(stat, alive) {
    const edBox = document.getElementById('emp-edicts');
    const edCount = document.getElementById('emp-edicts-count');
    const edicts = alive ? getStatEdicts(stat) : [];
    if (edCount) edCount.textContent = edicts.length ? `(${edicts.length})` : '';
    if (edBox) {
        edBox.innerHTML = edicts.length
            ? edicts.map(ed => renderChip(ed, 'edict-chip', '', getIconPath(ed) || '/gfx/interface/icons/menu_icon_edicts.dds')).join('')
            : `<span class="muted-note">No active edicts.</span>`;
        hydrateDdsImages(edBox);
    }

    const polBox = document.getElementById('emp-policies');
    const polSum = document.getElementById('emp-policies-summary');
    const policies = alive ? getStatPolicies(stat) : [];
    if (polSum) polSum.textContent = `Active Policies (${policies.length})`;
    if (polBox) {
        if (policies.length === 0) {
            polBox.innerHTML = `<span class="muted-note">No policy data recorded.</span>`;
        } else {
            const sortedPols = policies.slice().sort((a, b) => (a.policy || '').localeCompare(b.policy || ''));
            polBox.innerHTML = sortedPols.map(p => `
                <div class="policy-card" title="${escapeHtml(p.policy)}: ${escapeHtml(p.selected)}">
                    <span class="policy-cat">${escapeHtml(p.policy)}</span>
                    <span class="policy-val">${escapeHtml(p.selected)}</span>
                </div>
            `).join('');
        }
    }
}

// --- LEADERBOARD VIEW ---
function renderLeaderboard() {
    if (!timelineData) return;
    const lbContainer = document.querySelector('#lb-scroll-container .table-scroll');
    const prevScroll = lbContainer ? lbContainer.scrollTop : 0;

    const slider = document.getElementById('timeline-slider');
    const currentDate = globalDates[parseInt(slider.value, 10)];
    const query = (document.getElementById('lb-search').value || '').toLowerCase();

    const rows = [];
    let totalPlayers = 0;
    let activeCount = 0;

    for (const [pid, p] of Object.entries(timelineData.players)) {
        const isNpcPlaceholder = p.name.startsWith('Ai Empire') || p.name.startsWith('Defeated Player');
        const stat = (p.stats_history || []).filter(s => s.date <= currentDate).pop();
        if (!stat) continue;

        const alive = isEmpireAliveAt(stat) && !isNpcPlaceholder;
        if (!isNpcPlaceholder) totalPlayers++;
        if (alive) activeCount++;
        if (lbActiveOnly && !alive) continue;

        const fullLabel = `${p.name} ${p.empire_name || ''}`.toLowerCase();
        if (query && !fullLabel.includes(query)) continue;

        const res = stat.resources || {};
        const alloysNet = alive && res.alloys ? res.alloys.balance : 0;
        const alloysStock = alive && res.alloys ? res.alloys.stockpile : 0;
        const physNet = alive && res.physics_research ? res.physics_research.balance : 0;
        const socNet = alive && res.society_research ? res.society_research.balance : 0;
        const engNet = alive && res.engineering_research ? res.engineering_research.balance : 0;
        const totalResearch = physNet + socNet + engNet;
        const unityNet = alive && res.unity ? res.unity.balance : 0;
        const unityStock = alive && res.unity ? res.unity.stockpile : 0;

        rows.push({
            pid,
            alive,
            name: p.name,
            empire_name: p.empire_name && p.empire_name !== p.name ? p.empire_name : '',
            origin: stat.origin || 'None',
            government: stat.government && stat.government !== 'Eliminated' ? stat.government : (alive ? '' : 'Eliminated'),
            owned_planets: alive ? (stat.owned_planets || 0) : 0,
            military_power: alive ? (stat.military_power || 0) : 0,
            used_naval_capacity: alive ? Number(stat.used_naval_capacity || 0) : 0,
            max_naval_capacity: alive ? Number(stat.max_naval_capacity || 0) : 0,
            economy_power: alive ? (stat.economy_power || 0) : 0,
            tech_power: alive ? (stat.tech_power || 0) : 0,
            alloys_net: alloysNet,
            alloys_stock: alloysStock,
            total_research: totalResearch,
            unity_net: unityNet,
            unity_stock: unityStock
        });
    }

    document.getElementById('lb-count-label').textContent = `(${activeCount} active / ${totalPlayers} total players)`;

    // Highlight Strip (across alive players at this date)
    const hiEl = document.getElementById('lb-highlights');
    if (hiEl) {
        const aliveRows = rows.filter(r => r.alive);
        if (aliveRows.length > 0) {
            const topFleet = aliveRows.reduce((a, b) => b.military_power > a.military_power ? b : a);
            const topEco = aliveRows.reduce((a, b) => b.economy_power > a.economy_power ? b : a);
            const topTech = aliveRows.reduce((a, b) => b.tech_power > a.tech_power ? b : a);
            const topPlan = aliveRows.reduce((a, b) => b.owned_planets > a.owned_planets ? b : a);

            hiEl.innerHTML = [
                { lbl: 'Highest Fleet Power', row: topFleet, val: formatNum(topFleet.military_power), color: 'var(--rose)' },
                { lbl: 'Strongest Economy', row: topEco, val: formatNum(topEco.economy_power), color: 'var(--gold)' },
                { lbl: 'Tech Leader', row: topTech, val: `${formatNum(topTech.tech_power)} (+${formatNum(topTech.total_research)}/mo)`, color: 'var(--cyan)' },
                { lbl: 'Most Planets', row: topPlan, val: `${topPlan.owned_planets} worlds`, color: 'var(--teal)' }
            ].map(c => `
                <div class="lb-hi-card" onclick="jumpToPlayer('${escapeHtml(c.row.pid)}')" title="Inspect ${escapeHtml(c.row.name)}">
                    <span class="lb-hi-lbl">${c.lbl}</span>
                    <span class="lb-hi-player">${escapeHtml(c.row.name)}</span>
                    <span class="lb-hi-val" style="color:${c.color};">${c.val}</span>
                </div>
            `).join('');
        } else {
            hiEl.innerHTML = '';
        }
    }

    rows.sort((a, b) => {
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        const va = a[lbSortKey], vb = b[lbSortKey];
        if (typeof va === 'string') return lbSortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
        return lbSortAsc ? (va - vb) : (vb - va);
    });

    const maxFleet = Math.max(1, ...rows.map(r => r.military_power));
    const maxEco = Math.max(1, ...rows.map(r => r.economy_power));
    const maxTech = Math.max(1, ...rows.map(r => r.tech_power));

    const tbody = document.getElementById('lb-tbody');
    tbody.innerHTML = rows.map((r, i) => {
        const rank = i + 1;
        const rankClass = (r.alive && rank <= 3) ? `top-${rank}` : '';
        const originIcon = getIconPath(r.origin);
        const originImg = originIcon ? `<img class="game-icon" data-dds="${escapeHtml(originIcon)}" alt=""> ` : '';
        const fleetPct = Math.min(100, Math.round((r.military_power / maxFleet) * 100));
        const ecoPct = Math.min(100, Math.round((r.economy_power / maxEco) * 100));
        const techPct = Math.min(100, Math.round((r.tech_power / maxTech) * 100));
        const alloyColor = r.alloys_net < 0 ? 'var(--rose)' : 'var(--emerald)';
        const unityColor = r.unity_net < 0 ? 'var(--rose)' : 'var(--teal)';
        const deadBadge = !r.alive ? ` <span style="color:var(--red); font-size:0.78em;">[ELIMINATED]</span>` : '';
        const ncOver = r.max_naval_capacity > 0 && r.used_naval_capacity > r.max_naval_capacity;
        const ncStr = r.max_naval_capacity > 0
            ? `${formatNum(r.used_naval_capacity)} / ${formatNum(r.max_naval_capacity)}`
            : formatNum(r.used_naval_capacity);

        return `<tr class="lb-row ${r.alive ? '' : 'dead'}" onclick="jumpToPlayer('${escapeHtml(r.pid)}')" title="Click to inspect ${escapeHtml(r.name)}">
            <td class="lb-rank ${rankClass}">#${rank}</td>
            <td>
                <strong style="color:var(--teal);">${escapeHtml(r.name)}</strong>${deadBadge}
                ${r.empire_name ? `<div style="font-size:0.8em; color:var(--text-muted);">${escapeHtml(r.empire_name)}</div>` : ''}
            </td>
            <td>
                <div style="display:flex; align-items:center; gap:6px;">${originImg}<span>${escapeHtml(r.origin)}</span></div>
                ${r.government ? `<div style="font-size:0.78em; color:var(--cyan);">${escapeHtml(r.government)}</div>` : ''}
            </td>
            <td style="font-family:var(--font-mono); font-weight:700; color:var(--cyan);">${r.owned_planets}</td>
            <td>
                <div class="lb-bar-wrap">
                    <div class="lb-bar fleet" style="width:${fleetPct}%;"></div>
                    <span class="lb-val" style="color:var(--rose);">${formatNum(r.military_power)}</span>
                </div>
            </td>
            <td style="font-family:var(--font-mono); font-weight:600; color:${ncOver ? 'var(--red)' : 'var(--teal)'};">${ncStr}</td>
            <td>
                <div class="lb-bar-wrap">
                    <div class="lb-bar eco" style="width:${ecoPct}%;"></div>
                    <span class="lb-val" style="color:var(--gold);">${formatNum(r.economy_power)}</span>
                </div>
            </td>
            <td>
                <div class="lb-bar-wrap">
                    <div class="lb-bar tech" style="width:${techPct}%;"></div>
                    <span class="lb-val" style="color:#93c5fd;">${formatNum(r.tech_power)}</span>
                </div>
            </td>
            <td>
                <div style="font-family:var(--font-mono); font-weight:700; color:${alloyColor};">${formatNet(r.alloys_net)}</div>
                <div style="font-family:var(--font-mono); font-size:0.78em; color:var(--text-muted);">${formatCompact(r.alloys_stock)}</div>
            </td>
            <td style="font-family:var(--font-mono); font-weight:700; color:#7dd3fc;">+${formatNum(r.total_research)}</td>
            <td style="font-family:var(--font-mono); color:${unityColor}; font-weight:700;" title="Unity Stockpile: ${formatNum(r.unity_stock)}">${formatNet(r.unity_net)}</td>
        </tr>`;
    }).join('');

    hydrateDdsImages(tbody);
    if (lbContainer) lbContainer.scrollTop = prevScroll;
}

function toggleRosterAliveOnly(btn) {
    rosterAliveOnly = !rosterAliveOnly;
    if (btn) btn.classList.toggle('active', rosterAliveOnly);
    renderMatchRoster();
}

function renderMatchRoster() {
    const grid = document.getElementById('roster-grid');
    if (!grid || !timelineData) return;

    const slider = document.getElementById('timeline-slider');
    const currentDate = globalDates[parseInt(slider.value, 10)] || '';
    const query = (document.getElementById('roster-search')?.value || '').trim().toLowerCase();

    const cards = [];
    let totalPlayers = 0;
    let aliveCount = 0;

    for (const [pid, p] of Object.entries(timelineData.players || {})) {
        const isNpcPlaceholder = p.name.startsWith('Ai Empire') || p.name.startsWith('Defeated Player');
        if (isNpcPlaceholder) continue;
        const stat = (p.stats_history || []).filter(s => s.date <= currentDate).pop();
        if (!stat) continue;

        totalPlayers++;
        const alive = isEmpireAliveAt(stat);
        if (alive) aliveCount++;
        if (rosterAliveOnly && !alive) continue;

        const origin = stat.origin || 'None';
        const gov = (stat.government && stat.government !== 'Eliminated') ? stat.government : '';
        const ethics = getStatEthics(stat);
        const civics = getStatCivics(stat);
        const empireName = (p.empire_name && p.empire_name !== p.name) ? p.empire_name : '';

        const hay = [p.name, empireName, origin, gov, ...ethics, ...civics].join(' ').toLowerCase();
        if (query && !hay.includes(query)) continue;

        cards.push({
            pid,
            alive,
            name: p.name,
            empireName,
            origin,
            gov,
            ethics,
            civics,
            eco: alive ? Number(stat.economy_power || 0) : 0,
            tech: alive ? Number(stat.tech_power || 0) : 0,
            usedNc: alive ? Number(stat.used_naval_capacity || 0) : 0,
            maxNc: alive ? Number(stat.max_naval_capacity || 0) : 0
        });
    }

    cards.sort((a, b) => {
        if (a.alive !== b.alive) return a.alive ? -1 : 1;
        return a.name.localeCompare(b.name);
    });

    const lbl = document.getElementById('roster-count-label');
    if (lbl) lbl.textContent = `(${aliveCount} alive / ${totalPlayers} players)`;

    if (cards.length === 0) {
        grid.innerHTML = `<div class="archive-empty">No empires match "${escapeHtml(query)}" at ${escapeHtml(currentDate)}.</div>`;
        return;
    }

    grid.innerHTML = cards.map(c => {
        const chips = [];
        if (c.origin && c.origin !== 'None') chips.push(renderChip(c.origin, 'origin-chip'));
        if (c.gov) chips.push(renderChip(c.gov, 'gov-chip'));
        c.ethics.forEach(e => chips.push(renderChip(e, 'ethic-chip')));
        c.civics.forEach(cv => chips.push(renderChip(cv)));

        const ncOver = c.maxNc > 0 && c.usedNc > c.maxNc;
        const ncText = c.maxNc > 0 ? `${formatNum(c.usedNc)} / ${formatNum(c.maxNc)}` : formatNum(c.usedNc);
        const ncIcon = getIconPath('naval_capacity') || '/gfx/interface/icons/navy_size_icon.dds';
        const statusPill = c.alive
            ? `<span class="match-cta" style="font-size:0.8em;">Inspect →</span>`
            : `<span class="chip elim-chip" style="padding:2px 7px; font-size:0.74em;">☠️ ELIMINATED</span>`;

        return `
            <article class="roster-card${c.alive ? '' : ' dead'}" onclick="jumpToPlayer('${escapeHtml(c.pid)}')" title="Open Empire Inspector for ${escapeHtml(c.name)}">
                <div class="roster-card-head">
                    <div>
                        <div class="roster-player-name">${escapeHtml(c.name)}</div>
                        ${c.empireName ? `<div class="roster-empire-name">${escapeHtml(c.empireName)}</div>` : ''}
                    </div>
                    ${statusPill}
                </div>
                <div class="roster-chips">${chips.join('')}</div>
                <div class="roster-metrics">
                    <div class="roster-metric-box">
                        <div class="roster-metric-lbl"><img data-dds="/gfx/interface/planetview/trade_value.dds" alt=""> Eco Power</div>
                        <div class="roster-metric-val" style="color:var(--gold);">${formatNum(c.eco)}</div>
                    </div>
                    <div class="roster-metric-box">
                        <div class="roster-metric-lbl"><img data-dds="/gfx/interface/icons/research_icon.dds" alt=""> Tech Power</div>
                        <div class="roster-metric-val" style="color:#93c5fd;">${formatNum(c.tech)}</div>
                    </div>
                    <div class="roster-metric-box">
                        <div class="roster-metric-lbl"><img data-dds="${escapeHtml(ncIcon)}" alt=""> Naval Cap</div>
                        <div class="roster-metric-val" style="color:${ncOver ? 'var(--red)' : 'var(--teal)'};">${ncText}</div>
                    </div>
                </div>
            </article>
        `;
    }).join('');

    hydrateDdsImages(grid);
}

// --- MAIN VIEW UPDATE ---
function updateView(preserveScroll = false) {
    if (!timelineData) return;
    const slider = document.getElementById('timeline-slider');
    const idx = parseInt(slider.value, 10) || 0;
    const currentDate = globalDates[idx] || '';
    const baseYear = globalDates.length ? (parseInt(globalDates[0].split('.')[0], 10) || 2200) : 2200;
    const exactYear = dateToExactYearInt(currentDate, baseYear);

    document.getElementById('date-display').textContent = `Date: ${currentDate}`;
    document.getElementById('elapsed-display').textContent = `Year ${exactYear}`;
    document.getElementById('snapshot-display').textContent = `${idx + 1} / ${globalDates.length}`;

    updateNotifBadge(currentDate);
    updateIdeoBadge(currentDate);

    if (document.getElementById('view-roster').classList.contains('active')) renderMatchRoster();
    if (document.getElementById('view-leaderboard').classList.contains('active')) renderLeaderboard();
    if (document.getElementById('view-notifications').classList.contains('active')) renderNotifications();
    if (document.getElementById('view-ideologies').classList.contains('active')) renderIdeologies();

    const player = timelineData.players[document.getElementById('player-select').value];
    if (!player) return;

    document.getElementById('emp-name').textContent = player.empire_name && player.empire_name !== player.name
        ? `${player.name} (${player.empire_name})`
        : player.name;

    const currentStats = (player.stats_history || []).filter(s => s.date <= currentDate).pop();
    if (!currentStats) return;

    const alive = isEmpireAliveAt(currentStats);
    const planetText = (alive && currentStats.legal_planets && currentStats.controlled_planets !== undefined && currentStats.controlled_planets < currentStats.legal_planets)
        ? `${currentStats.controlled_planets} (${currentStats.legal_planets})`
        : (alive ? currentStats.owned_planets : 0);

    document.getElementById('emp-planets').textContent = planetText;
    document.getElementById('emp-eco').textContent = formatNum(alive ? currentStats.economy_power : 0);
    document.getElementById('emp-tech').textContent = formatNum(alive ? currentStats.tech_power : 0);
    document.getElementById('emp-fleet').textContent = formatNum(alive ? currentStats.military_power : 0);

    const ncEl = document.getElementById('emp-naval-cap');
    const ncWrap = document.getElementById('emp-naval-cap-wrap');
    const ncBar = document.getElementById('emp-naval-cap-bar');
    const ncIconEl = document.getElementById('emp-naval-cap-icon');
    const ncIconPath = getIconPath('naval_capacity') || '/gfx/interface/icons/navy_size_icon.dds';
    if (ncIconEl && ncIconEl.getAttribute('data-dds') !== ncIconPath) {
        ncIconEl.setAttribute('data-dds', ncIconPath);
        hydrateDdsImages(ncWrap);
    }
    if (ncEl) {
        const usedNc = alive ? Number(currentStats.used_naval_capacity || 0) : 0;
        const maxNc = alive ? Number(currentStats.max_naval_capacity || 0) : 0;
        const overCap = alive && maxNc > 0 && usedNc > maxNc;
        ncEl.textContent = maxNc > 0 ? `${formatNum(usedNc)} / ${formatNum(maxNc)}` : formatNum(usedNc);
        ncEl.classList.toggle('over-cap', overCap);
        if (ncBar) {
            const pct = maxNc > 0 ? Math.min(100, Math.round((usedNc / maxNc) * 100)) : 0;
            ncBar.style.width = `${pct}%`;
            ncBar.classList.toggle('over', overCap);
        }
        if (ncWrap) {
            const bd = currentStats.naval_cap_breakdown || {};
            const fleetSz = Number(currentStats.fleet_size || 0);
            const tipParts = [`Used Naval Cap: ${formatNum(usedNc)}`];
            if (fleetSz > 0 && Math.abs(fleetSz - usedNc) >= 1) tipParts.push(`Base Fleet Size: ${formatNum(fleetSz)}`);
            if (maxNc > 0) {
                if (bd.direct) tipParts.push(`Max Naval Cap: ${formatNum(maxNc)}`);
                else {
                    const pieces = [];
                    if (bd.base) pieces.push(`Base ${bd.base}`);
                    if (bd.techs) pieces.push(`Techs +${bd.techs}`);
                    if (bd.anchorages) pieces.push(`Anchorages +${bd.anchorages}`);
                    if (bd.soldiers) pieces.push(`Soldiers +${bd.soldiers}`);
                    if (bd.other_flat) pieces.push(`Other +${bd.other_flat}`);
                    const multStr = bd.mult_pct ? ` × ${100 + bd.mult_pct}%` : '';
                    tipParts.push(`Est. Max Naval Cap: ${formatNum(maxNc)} (${pieces.join(', ')}${multStr})`);
                }
                if (overCap) tipParts.push(`Over Cap: +${formatNum(usedNc - maxNc)}`);
            }
            ncWrap.title = tipParts.join(' | ');
        }
    }

    let civicsHtml = "";
    if (!alive) civicsHtml += `<span class="chip elim-chip">☠️ ELIMINATED</span>`;
    if (currentStats.origin && currentStats.origin !== "None") civicsHtml += renderChip(currentStats.origin, 'origin-chip');
    if (currentStats.government && currentStats.government !== "Eliminated") civicsHtml += renderChip(currentStats.government, 'gov-chip', '');
    getStatEthics(currentStats).forEach(eth => { civicsHtml += renderChip(eth, 'ethic-chip'); });
    getStatCivics(currentStats).forEach(c => { civicsHtml += renderChip(c); });
    if (alive && currentStats.active_agenda && currentStats.active_agenda !== "None") {
        civicsHtml += `<span class="chip agenda-chip">Agenda: ${escapeHtml(currentStats.active_agenda)} (${formatNum(currentStats.agenda_progress || 0)})</span>`;
    }
    const currIdeo = alive ? getStatIdeology(currentStats) : null;
    if (currIdeo) {
        const idIcon = currIdeo.icon || getIconPath(currIdeo.ethic_key) || '/gfx/interface/ideologies/ideology.dds';
        const roleSuffix = currIdeo.is_leader ? ' (Leader)' : '';
        civicsHtml += `<span class="chip ideo-chip" onclick="switchMainView('view-ideologies', document.getElementById('nav-ideo-btn'))" title="Open Ideologies tab"><img data-dds="${escapeHtml(idIcon)}" alt="">Ideology: ${escapeHtml(currIdeo.name)}${roleSuffix}</span>`;
    }
    const civBox = document.getElementById('emp-civics');
    civBox.innerHTML = civicsHtml;
    hydrateDdsImages(civBox);

    const traitsBox = document.getElementById('emp-traits');
    traitsBox.innerHTML = getStatTraits(currentStats).map(t => renderChip(t)).join('');
    hydrateDdsImages(traitsBox);

    let resHtml = "";
    for (const { key, label, icon } of resConfig) {
        const data = (alive && currentStats.resources && currentStats.resources[key]) ? currentStats.resources[key] : { stockpile: 0, balance: 0 };
        const netClass = data.balance < 0 ? "neg" : "";
        resHtml += `<div class="res-item">
            <span class="res-label"><img class="game-icon" data-dds="${icon}" alt="${label}"> ${label}</span>
            <div><span class="val">${formatNum(data.stockpile)}</span><span class="net ${netClass}">${formatNet(data.balance)}</span></div>
        </div>`;
    }
    const resContainer = document.getElementById('emp-resources');
    resContainer.innerHTML = resHtml;
    hydrateDdsImages(resContainer);

    renderEmpireIdeology(currIdeo, alive);
    renderEmpireDiplomacy(getStatDiplo(currentStats), alive);
    renderEmpireEdictsAndPolicies(currentStats, alive);
    renderEmpireMegastructures(getStatMegas(currentStats), alive);

    if (document.getElementById('tab-visual-timeline').classList.contains('active')) {
        renderVisualTimeline(player, currentDate, preserveScroll);
    }
    if (document.getElementById('tab-power-chart').classList.contains('active')) {
        renderPowerChart(player, currentDate);
    }

    // Military Fleets
    const fleetTab = document.getElementById('tab-fleets');
    const prevFleetScroll = fleetTab.scrollTop;
    const fleetFeed = document.getElementById('fleet-feed');
    fleetFeed.innerHTML = "";
    const currFleets = alive ? getStatFleets(currentStats) : [];
    if (currFleets && currFleets.length > 0) {
        currFleets.forEach(f => {
            const templates = f.templates || [];
            const totalShips = f.ship_count !== undefined ? f.ship_count : (f.ships ? f.ships.length : 0);
            const cond = f.condition || { hull_pct: 100, armor_pct: 100, shield_pct: 100 };
            const shipsHtml = templates.map(renderTemplateGroup).join('');
            const openClass = closedFleetNames.has(f.name) ? '' : 'open';
            const safeFleetName = f.name.replace(/'/g, "\\'");

            const usesNc = f.uses_naval_capacity !== false;
            const fleetNcVal = Number(f.naval_cap || 0);
            const tplNc = f.template_naval_cap;
            const ncBadgeLabel = usesNc
                ? (tplNc && tplNc > fleetNcVal ? `Naval Cap: ${formatNum(fleetNcVal)} / ${formatNum(tplNc)}` : `Naval Cap: ${formatNum(fleetNcVal)}`)
                : 'Naval Cap: 0 (Free)';
            const ncBadgeCls = usesNc ? 'fleet-nc-badge' : 'fleet-nc-badge free-cap';
            const fleetNcIcon = getIconPath('naval_capacity') || '/gfx/interface/icons/navy_size_icon.dds';

            fleetFeed.innerHTML += `
                <div class="fleet-box">
                    <div class="fleet-header" onclick="toggleFleet(this, '${safeFleetName}')">
                        <span>${escapeHtml(f.name)} <span style="color:var(--text-muted); font-weight:400; font-size:0.9em;">(${totalShips} ships)</span></span>
                        <div class="fleet-meta">
                            <span class="${ncBadgeCls}"><img class="game-icon" data-dds="${escapeHtml(fleetNcIcon)}" alt=""> ${ncBadgeLabel}</span>
                            <span style="color:var(--rose); display:flex; align-items:center; gap:5px;">
                                <img class="game-icon" data-dds="/gfx/interface/system/offensive_value.dds" alt=""> ${formatNum(f.power)}
                            </span>
                        </div>
                    </div>
                    <div class="fleet-cond-strip">
                        <span><img class="game-icon" data-dds="/gfx/interface/icons/ship_stats/hit_points.dds" alt=""> Hull: <strong>${cond.hull_pct}%</strong></span>
                        <span><img class="game-icon" data-dds="/gfx/interface/icons/ship_stats/armor.dds" alt=""> Armor: <strong>${cond.armor_pct}%</strong></span>
                        <span><img class="game-icon" data-dds="/gfx/interface/icons/ship_stats/shield.dds" alt=""> Shields: <strong>${cond.shield_pct}%</strong></span>
                    </div>
                    <div class="fleet-body ${openClass}">${shipsHtml || "No ships available."}</div>
                </div>
            `;
        });
        hydrateDdsImages(fleetFeed);
        if (preserveScroll) fleetTab.scrollTop = prevFleetScroll;
    } else {
        fleetFeed.innerHTML = "<p style='color:var(--text-muted);'>No military fleets found at this date.</p>";
    }

    // Tech Research
    renderTechFeedForRange(player, currentDate, '', false);

    // Unified Timeline Feed
    renderBuildFeedForRange(player, currentDate, '', false);
}

function renderTechFeedForRange(player, currentDate, minDate = '', includeAll = false) {
    const techFeed = document.getElementById('tech-feed');
    techFeed.innerHTML = "";
    const playerTechs = (player.tech_events || []).filter(t => {
        if (minDate && t.date < minDate) return false;
        if (t.date > currentDate) return false;
        if (!includeAll) {
            if (t.starting && !showStartingTechs) return false;
            if (techFilter !== 'ALL' && t.area !== techFilter) return false;
        }
        return true;
    });

    if (playerTechs.length > 0) {
        techFeed.innerHTML = playerTechs.map(t => {
            const areaLabel = t.area ? t.area.charAt(0).toUpperCase() + t.area.slice(1) : 'Tech';
            const fallbackAreaIcon = `/gfx/interface/icons/resources/${t.area || 'physics'}_research.dds`;
            const iconPath = t.icon || fallbackAreaIcon;
            const startTag = t.starting ? `<span style="color:var(--text-muted); font-size:0.8em;">(Starting)</span>` : '';
            return `<li data-area="${escapeHtml(t.area || 'physics')}" data-starting="${t.starting ? '1' : '0'}">
                <span class="date-badge">[${escapeHtml(t.date)}]</span>
                <span class="src-badge ${escapeHtml(t.area)}">${escapeHtml(areaLabel)}</span>
                <span class="tier-badge">T${t.tier || 1}</span>
                <img class="game-icon" data-dds="${escapeHtml(iconPath)}" alt="">
                <span class="item-build">${escapeHtml(t.name)}</span>
                ${startTag}
            </li>`;
        }).join('');
        hydrateDdsImages(techFeed);
    } else {
        techFeed.innerHTML = "<li style='color:var(--text-muted);'>No researched technologies matching filter in this range.</li>";
    }
}

function renderBuildFeedForRange(player, currentDate, minDate = '', includeAll = false) {
    const buildFeed = document.getElementById('build-feed');
    let timelineEvents = [];
    const effectiveFilter = includeAll ? 'ALL' : feedFilter;

    if (effectiveFilter === 'ALL' || effectiveFilter === 'PLANET') {
        for (const planetId in player.planets) {
            (player.planets[planetId].builds || []).forEach(b => {
                if ((!minDate || b.date >= minDate) && b.date <= currentDate) {
                    timelineEvents.push({ ...b, category: 'PLANET', sourceLabel: player.planets[planetId].name });
                }
            });
        }
    }

    if (effectiveFilter !== 'PLANET' && player.empire_events) {
        player.empire_events.forEach(e => {
            if ((minDate && e.date < minDate) || e.date > currentDate) return;
            const isDiplo = DIPLO_EVENT_TYPES.has(e.type);
            const isEdictPol = EDICT_POLICY_EVENT_TYPES.has(e.type);
            const isMega = MEGA_EVENT_TYPES.has(e.type);

            if (effectiveFilter === 'DIPLO' && !isDiplo) return;
            if (effectiveFilter === 'EDICT_POLICY' && !isEdictPol) return;
            if (effectiveFilter === 'MEGA' && !isMega) return;
            if (effectiveFilter === 'EMPIRE' && (isDiplo || isMega)) return;

            timelineEvents.push({
                ...e,
                category: isMega ? 'MEGA' : (isDiplo ? 'DIPLO' : 'EMPIRE'),
                sourceLabel: isMega ? 'Megastructure' : (isDiplo ? 'Diplomacy' : 'Empire')
            });
        });
    }

    buildFeed.innerHTML = timelineEvents
        .sort((a, b) => a.date.localeCompare(b.date))
        .map(ev => {
            const { text: actionText, cls: textClass } = formatEventLabel(ev);
            const badgeClass = ev.category === 'MEGA'
                ? 'src-badge mega'
                : (ev.category === 'DIPLO'
                    ? 'src-badge diplomacy'
                    : (ev.category === 'EMPIRE' ? 'src-badge empire' : 'src-badge'));
            const iconPath = resolveEventIcon(ev);
            const isEp = EDICT_POLICY_EVENT_TYPES.has(ev.type) ? '1' : '0';
            return `<li data-cat="${escapeHtml(ev.category)}" data-ep="${isEp}"><span class="date-badge">[${escapeHtml(ev.date)}]</span> <span class="${badgeClass}">${escapeHtml(ev.sourceLabel)}</span> &rarr; <img class="game-icon" data-dds="${escapeHtml(iconPath)}" alt=""> <span class="${textClass}">${escapeHtml(actionText)}</span></li>`;
        })
        .join('');

    hydrateDdsImages(buildFeed);
}

function openDisclaimerModal(force = false) {
    try {
        if (!force && localStorage.getItem('colosseum_pdx_disclaimer_ack') === '1') return;
    } catch (_) {}
    const modal = document.getElementById('disclaimer-modal');
    if (modal) modal.style.display = 'flex';
}

function closeDisclaimerModal() {
    try {
        localStorage.setItem('colosseum_pdx_disclaimer_ack', '1');
    } catch (_) {}
    const modal = document.getElementById('disclaimer-modal');
    if (modal) modal.style.display = 'none';
}

window.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
        closePlayerModal();
        closeExportModal();
        closeDisclaimerModal();
    }
});

// --- BOOT ---
loadArchiveManifest();
if (!new URLSearchParams(window.location.search).get('match')) {
    openDisclaimerModal(false);
}
