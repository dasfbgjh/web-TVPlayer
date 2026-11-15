let sidebarOpen = true;
let videoInfo = null;
let qualities = [];
let rates = [];
let programs = [];
let currentProgramIndex = -1;

let playerOnTop = true;

let controlsTimer = null;
const CONTROLS_TIMEOUT = 3000;
function showControls() {
    const overlay = document.getElementById('controls');
    const placeholder = document.getElementById('placeholder');
    overlay.classList.add('visible');
    placeholder.classList.add('cursor-visible');
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(() => {
        if (isBadgeMenuOpen() || seeking || volumeDragging) {
            showControls();
            return;
        }
        overlay.classList.remove('visible');
        placeholder.classList.remove('cursor-visible');
    }, CONTROLS_TIMEOUT);
}
function hideControls() {
    clearTimeout(controlsTimer);
    closeBadgeMenus();
    document.getElementById('controls').classList.remove('visible');
    document.getElementById('placeholder').classList.remove('cursor-visible');
}

function toggleZOrder() {
    if (window.native && window.native.togglePlayerZOrder) {
        window.native.togglePlayerZOrder();
        playerOnTop = !playerOnTop;
        document.getElementById('zorderTrack').classList.toggle('on', !playerOnTop);
    }
}

function syncSidebarOffset() {
    const overlay = document.getElementById('controls');
    if (!overlay) return;
    overlay.classList.toggle('sidebar-offset', sidebarOpen && !isFullscreen);
}

function toggleSidebar() {
    sidebarOpen = !sidebarOpen;
    document.getElementById('sidebar').classList.toggle('open', sidebarOpen);
    document.getElementById('sidebarCollapse').classList.toggle('open', sidebarOpen);
    syncSidebarOffset();
}

function formatTime(seconds) {
    if (!seconds || !isFinite(seconds)) return '00:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return m.toString().padStart(2, '0') + ':' + s.toString().padStart(2, '0');
}

function togglePlay() {
    if (!videoInfo) return;
    nativeCall('webviewExecuteScript', 'player-webview', videoInfo.paused ? 'tvCommand("play")' : 'tvCommand("pause")');
}

function skip(delta) {
    if (!videoInfo) return;
    nativeCall('webviewExecuteScript', 'player-webview', 'tvCommand("seek",' + (videoInfo.currentTime + delta) + ')');
}

let seeking = false;
let seekRatio = 0;
let pendingSeek = null;
let volumeDragging = false;
let volumeRatio = 1;
let pendingVolume = null;

function pointerRatio(id, e) {
    const bar = document.getElementById(id);
    const rect = bar.getBoundingClientRect();
    if (!rect.width) return 0;
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
}

function renderSeekPreview(ratio) {
    document.getElementById('progressFill').style.width = (ratio * 100) + '%';
    if (videoInfo && videoInfo.duration && isFinite(videoInfo.duration)) {
        document.getElementById('timeDisplay').textContent =
            formatTime(ratio * videoInfo.duration) + ' / ' + formatTime(videoInfo.duration);
    }
}

function renderVolumePreview(ratio) {
    document.getElementById('volumeFill').style.width = (ratio * 100) + '%';
    document.getElementById('volumeValue').textContent = Math.round(ratio * 100);
}

function startSeek(e) {
    if (e.button !== 0) return;
    showControls();
    seeking = true;
    pendingSeek = null;
    seekRatio = pointerRatio('progressBar', e);
    renderSeekPreview(seekRatio);
    const bar = document.getElementById('progressBar');
    bar.classList.add('dragging');
    if (bar.setPointerCapture) {
        try { bar.setPointerCapture(e.pointerId); } catch (err) { }
    }
}

function moveSeek(e) {
    if (!seeking) return;
    seekRatio = pointerRatio('progressBar', e);
    renderSeekPreview(seekRatio);
}

function endSeek() {
    if (!seeking) return;
    seeking = false;
    document.getElementById('progressBar').classList.remove('dragging');
    if (!videoInfo || !videoInfo.duration || !isFinite(videoInfo.duration)) return;
    const target = seekRatio * videoInfo.duration;
    pendingSeek = { time: target, at: Date.now() };
    nativeCall('webviewExecuteScript', 'player-webview', 'tvCommand("seek",' + target + ')');
}

function startVolume(e) {
    if (e.button !== 0) return;
    showControls();
    volumeDragging = true;
    pendingVolume = null;
    volumeRatio = pointerRatio('volumeSlider', e);
    renderVolumePreview(volumeRatio);
    const bar = document.getElementById('volumeSlider');
    bar.classList.add('dragging');
    if (bar.setPointerCapture) {
        try { bar.setPointerCapture(e.pointerId); } catch (err) { }
    }
}

function moveVolume(e) {
    if (!volumeDragging) return;
    volumeRatio = pointerRatio('volumeSlider', e);
    renderVolumePreview(volumeRatio);
}

function endVolume() {
    if (!volumeDragging) return;
    volumeDragging = false;
    document.getElementById('volumeSlider').classList.remove('dragging');
    savedVolume = volumeRatio;
    pendingVolume = { volume: volumeRatio, at: Date.now() };
    nativeCall('webviewExecuteScript', 'player-webview', 'tvCommand("volume",' + volumeRatio + ')');
}

document.addEventListener('pointermove', (e) => {
    if (seeking) moveSeek(e);
    else if (volumeDragging) moveVolume(e);
});

document.addEventListener('pointerup', () => {
    if (seeking) endSeek();
    else if (volumeDragging) endVolume();
});

document.addEventListener('pointercancel', () => {
    if (seeking) {
        seeking = false;
        document.getElementById('progressBar').classList.remove('dragging');
        pendingSeek = null;
    }
    if (volumeDragging) {
        volumeDragging = false;
        document.getElementById('volumeSlider').classList.remove('dragging');
        pendingVolume = null;
    }
});

function prevChannel() {
    if (programs.length === 0) return;
    let idx = currentProgramIndex - 1;
    if (idx < 0) idx = programs.length - 1;
    selectProgram(idx);
}

function nextChannel() {
    if (programs.length === 0) return;
    let idx = currentProgramIndex + 1;
    if (idx >= programs.length) idx = 0;
    selectProgram(idx);
}

let isFullscreen = false;

function syncFullscreenUI() {
    document.getElementById('titlebar').style.display = isFullscreen ? 'none' : '';
    document.getElementById('sidebar').style.display = isFullscreen ? 'none' : '';
    document.getElementById('sidebarCollapse').style.display = isFullscreen ? 'none' : '';
    syncSidebarOffset();
}

function toggleFullscreen() {
    if (window.native && window.native.toggleFullscreen) {
        window.native.toggleFullscreen().then((state) => {
            isFullscreen = state;
            syncFullscreenUI();
        });
    }
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isFullscreen) {
        toggleFullscreen();
    }
});

setInterval(() => {
    if (window.native && window.native.isFullscreen) {
        window.native.isFullscreen().then((actual) => {
            if (actual !== isFullscreen) {
                isFullscreen = actual;
                syncFullscreenUI();
            }
        });
    }
}, 500);

function flashBadge(el, text) {
    clearTimeout(el.flashTimer);
    el.textContent = text;
    el.classList.add('badge-flash');
    el.flashTimer = setTimeout(() => {
        el.flashTimer = null;
        el.classList.remove('badge-flash');
        updateControls();
    }, 900);
}

function badgeElements(kind) {
    const isQuality = kind === 'quality';
    return {
        badge: document.getElementById(isQuality ? 'qualityBadge' : 'rateBadge'),
        menu: document.getElementById(isQuality ? 'qualityMenu' : 'rateMenu'),
        items: isQuality ? qualities : rates
    };
}

function isBadgeMenuOpen() {
    return document.querySelector('.badge-menu.open') !== null;
}

function closeBadgeMenus() {
    document.querySelectorAll('.badge-menu.open').forEach(menu => menu.classList.remove('open'));
}

const badgeMenuSignature = { quality: '', rate: '' };

function renderBadgeMenu(kind, force) {
    const { menu, items } = badgeElements(kind);
    const signature = items.map(item => (item.name || '') + '|' + (item.active ? 1 : 0)).join('\n');
    if (!force && signature === badgeMenuSignature[kind] && menu.innerHTML) return;
    badgeMenuSignature[kind] = signature;
    if (items.length === 0) {
        menu.innerHTML = '<div class="badge-menu-empty">无选项</div>';
        return;
    }
    menu.innerHTML = items.map((item, i) => {
        const cls = 'badge-menu-item' + (item.active ? ' active' : '');
        return `<div class="${cls}" onclick="selectBadgeItem('${kind}',${i})">${escapeHtml(item.name || '')}</div>`;
    }).join('');
}

function toggleBadgeMenu(kind) {
    const { badge, menu, items } = badgeElements(kind);
    if (!menu) return;
    if (menu.classList.contains('open')) {
        menu.classList.remove('open');
        return;
    }
    closeBadgeMenus();
    if (items.length <= 1) {
        flashBadge(badge, '无选项');
        return;
    }
    renderBadgeMenu(kind, true);
    menu.classList.add('open');
    showControls();
}

function selectBadgeItem(kind, index) {
    const { badge, items } = badgeElements(kind);
    const item = items[index];
    closeBadgeMenus();
    if (!item) return;
    if (item.id) {
        nativeCall('webviewExecuteScript', 'player-webview', 'tvCommand("clickElement",' + JSON.stringify(item.id) + ')');
    } else if (typeof item.rate === 'number') {
        nativeCall('webviewExecuteScript', 'player-webview', 'tvCommand("rate",' + item.rate + ')');
    } else {
        flashBadge(badge, '切换失败');
        return;
    }
    items.forEach(it => { it.active = false; });
    item.active = true;
    updateMenuBadges();
}

document.addEventListener('click', (e) => {
    if (e.target && e.target.closest && e.target.closest('.badge-group')) return;
    closeBadgeMenus();
});

const UA_PC = '';
const UA_MOBILE = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

let savedVolume = 0.8;

const M3U8_API_PATH = '/local/api/m3u8.html';

function navigatePlayer(url, ua) {
    if (videoInfo && videoInfo.volume !== undefined) {
        savedVolume = videoInfo.volume;
    }
    volumeApplied = false;
    pendingSeek = null;
    pendingVolume = null;
    episodes = [];
    currentEpisodeId = '';
    renderEpisodes();
    const userAgent = (ua === 'mobile') ? UA_MOBILE : UA_PC;
    nativeCall('webviewSetUserAgent', 'player-webview', userAgent);
    if (/\.m3u8(?:$|\?)/i.test(url)) {
        const origin = new URL(url).origin;
        nativeCall('webviewNavigate', 'player-webview', origin + M3U8_API_PATH + '?url=' + encodeURIComponent(url));
    } else {
        nativeCall('webviewNavigate', 'player-webview', url);
    }
}

function renderPrograms() {
    const panel = document.getElementById('programsPanel');
    if (programs.length === 0) {
        panel.innerHTML = '<div class="no-content">暂无节目数据</div>';
        return;
    }
    panel.innerHTML = programs.map((p, i) => `
                <div class="program-item ${i === currentProgramIndex ? 'active' : ''}" onclick="selectProgram(${i})">
                    ${p.pic ? '<img src="' + p.pic + '" />' : ''}
                    <div class="info">
                        <div class="name">${p.title}</div>
                        <div class="remark">${p.remark || ''}</div>
                    </div>
                </div>
            `).join('');
}

function selectProgram(index) {
    currentProgramIndex = index;
    const program = programs[index];
    if (program && program.url) {
        navigatePlayer(program.url, program.ua);
    }
    renderPrograms();
}

function updateMenuBadges() {
    const qualityBadge = document.getElementById('qualityBadge');
    if (!qualityBadge.flashTimer) {
        const activeQ = qualities.find(q => q.active);
        qualityBadge.textContent = activeQ ? activeQ.name : '--';
    }
    qualityBadge.classList.toggle('unavailable', qualities.length <= 1);
    qualityBadge.title = qualities.length <= 1 ? '当前页面无清晰度选项' : '选择清晰度';
    if (document.getElementById('qualityMenu').classList.contains('open')) renderBadgeMenu('quality');

    const rateBadge = document.getElementById('rateBadge');
    if (!rateBadge.flashTimer) {
        const activeR = rates.find(r => r.active);
        rateBadge.textContent = activeR ? activeR.name : '1x';
    }
    rateBadge.classList.toggle('unavailable', rates.length <= 1);
    rateBadge.title = rates.length <= 1 ? '当前页面无速率选项' : '选择播放速率';
    if (document.getElementById('rateMenu').classList.contains('open')) renderBadgeMenu('rate');
}

function updateControls() {
    if (!videoInfo) {
        updateMenuBadges();
        return;
    }
    const playBtn = document.getElementById('playBtn');
    playBtn.innerHTML = videoInfo.paused
        ? '<svg viewBox="0 0 18 18"><polygon points="5,2 16,9 5,16" /></svg>'
        : '<svg viewBox="0 0 18 18"><rect x="3" y="2" width="4" height="14" rx="1" /><rect x="11" y="2" width="4" height="14" rx="1" /></svg>';

    const timeDisplay = document.getElementById('timeDisplay');
    const progressFill = document.getElementById('progressFill');
    const duration = videoInfo.duration;
    if (duration && isFinite(duration)) {
        let displayTime = videoInfo.currentTime;
        if (seeking) {
            displayTime = seekRatio * duration;
        } else if (pendingSeek) {
            const settled = Math.abs(videoInfo.currentTime - pendingSeek.time) <= 1.5 ||
                Date.now() - pendingSeek.at > 1500;
            if (settled) {
                pendingSeek = null;
            } else {
                displayTime = pendingSeek.time;
            }
        }
        progressFill.style.width = (displayTime / duration) * 100 + '%';
        timeDisplay.textContent = formatTime(displayTime) + ' / ' + formatTime(duration);
    } else {
        timeDisplay.textContent = formatTime(videoInfo.currentTime) + ' / ' + formatTime(duration);
    }

    const volumeFill = document.getElementById('volumeFill');
    const volumeValue = document.getElementById('volumeValue');
    let displayVolume = typeof videoInfo.volume === 'number' ? videoInfo.volume : savedVolume;
    if (volumeDragging) {
        displayVolume = volumeRatio;
    } else if (pendingVolume) {
        const settled = Math.abs(displayVolume - pendingVolume.volume) <= 0.05 ||
            Date.now() - pendingVolume.at > 1200;
        if (settled) {
            pendingVolume = null;
        } else {
            displayVolume = pendingVolume.volume;
        }
    }
    volumeFill.style.width = (displayVolume * 100) + '%';
    volumeValue.textContent = Math.round(displayVolume * 100);

    updateMenuBadges();
}

let episodes = [];
let sidebarMode = 'channel';
let currentEpisodeId = '';

let volumeApplied = false;

window.addEventListener('ipc-message', (e) => {
    const { from, data } = e.detail;
    if (from === 'player-webview') {
        if (data.type === 'videoInfo') {
            videoInfo = data.data;
            if (!volumeApplied && videoInfo.volume !== undefined) {
                nativeCall('webviewExecuteScript', 'player-webview', 'tvCommand("volume",' + savedVolume + ')');
                volumeApplied = true;
            }
            updateControls();
        } else if (data.type === 'qualities') {
            qualities = data.data;
            updateControls();
        } else if (data.type === 'rates') {
            rates = data.data;
            updateControls();
        } else if (data.type === 'episodes') {
            episodes = Array.isArray(data.data) ? data.data : [];
            if (currentEpisodeId && !episodes.some(ep => ep.id === currentEpisodeId)) {
                currentEpisodeId = '';
            }
            renderEpisodes();
        }
    }
});

let channelCategories = [];
let currentCategoryIndex = 0;

function toProgram(ch) {
    return {
        title: ch.name,
        url: ch.url,
        remark: ''
    };
}

function loadCategoryFile(file) {
    return fetch(file)
        .then(r => {
            if (!r.ok) throw new Error(file);
            return r.json();
        })
        .catch(() => null);
}

function loadChannels() {
    const files = (Array.isArray(window.CHANNEL_FILES) && window.CHANNEL_FILES.length > 0)
        ? window.CHANNEL_FILES.slice()
        : ['channels.json'];

    Promise.all(files.map(loadCategoryFile))
        .then(results => {
            channelCategories = results
                .filter(c => c && Array.isArray(c.channels))
                .map(c => ({ tag: c.tag || '', name: c.name || '', channels: c.channels }));

            if (channelCategories.length > 0) {
                currentCategoryIndex = 0;
                programs = channelCategories[0].channels.map(toProgram);
                renderPrograms();
                renderCategoryTabs();
                return;
            }

            programs = [
                { title: 'CCTV-1 综合', url: 'https://tv.cctv.com/live/cctv1/', remark: '' },
                { title: 'CCTV-13 新闻', url: 'https://tv.cctv.com/live/cctv13/', remark: '' }
            ];
            renderPrograms();
        });
}

function renderCategoryTabs() {
    if (channelCategories.length === 0) return;

    const categoryTabsHtml = channelCategories.map((cat, i) =>
        `<div class="category-tab ${i === currentCategoryIndex ? 'active' : ''}" data-category="${i}" onclick="switchCategory(${i})">${cat.name}</div>`
    ).join('');

    const catSection = document.getElementById('categoryTabs');
    if (catSection) catSection.innerHTML = categoryTabsHtml;
}

function switchCategory(index) {
    currentCategoryIndex = index;
    const category = channelCategories[index];
    if (category) {
        programs = category.channels.map(toProgram);
        currentProgramIndex = -1;
        renderPrograms();
    }
    document.querySelectorAll('.category-tab').forEach((t, i) => {
        t.classList.toggle('active', i === index);
    });
}

function escapeHtml(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

let episodesSignature = '';

const EPISODE_GRID_WIDTH = 300;
const EPISODE_GRID_GAP = 6;
const EPISODE_CHIP_PADDING = 8;
const EPISODE_MIN_COLS = 1;
const EPISODE_MAX_COLS = 5;

function measureTextWidth(text) {
    let width = 0;
    for (const ch of String(text)) {
        width += ch.charCodeAt(0) < 0x2e80 ? 7 : 12;
    }
    return width;
}

function calcEpisodeColumns(titles) {
    const longest = titles.reduce((max, title) => Math.max(max, measureTextWidth(title)), 0);
    const chipWidth = longest + EPISODE_CHIP_PADDING + EPISODE_GRID_GAP;
    const cols = Math.floor((EPISODE_GRID_WIDTH + EPISODE_GRID_GAP) / chipWidth);
    return Math.max(EPISODE_MIN_COLS, Math.min(EPISODE_MAX_COLS, cols, titles.length));
}

function renderEpisodes() {
    const panel = document.getElementById('episodesPanel');
    const episodeTab = document.getElementById('episodeTab');
    if (!panel) return;

    if (episodeTab) {
        episodeTab.textContent = episodes.length > 0 ? '选集 (' + episodes.length + ')' : '选集';
    }

    const signature = currentEpisodeId + '\n' + episodes.map(ep => ep.id + '|' + ep.title + '|' + (ep.active ? 1 : 0)).join('\n');

    if (episodes.length === 0) {
        if (signature !== episodesSignature) {
            episodesSignature = signature;
            panel.innerHTML = '<div class="no-content">当前页面未检测到选集<br><span class="no-content-hint">直播频道通常没有选集，影视剧页面会自动出现</span></div>';
        }
        return;
    }

    if (signature === episodesSignature) return;
    episodesSignature = signature;

    const titles = episodes.map((ep, i) => ep.title || ('第 ' + (i + 1) + ' 集'));
    const cols = calcEpisodeColumns(titles);

    const chips = titles.map((title, i) => {
        const ep = episodes[i];
        const active = (ep.active || (ep.id && ep.id === currentEpisodeId)) ? 'active' : '';
        return `<div class="episode-chip ${active}" title="${escapeHtml(title)}" onclick="selectEpisode(${i})">${escapeHtml(title)}</div>`;
    }).join('');

    panel.innerHTML = `<div class="episode-title">共 ${episodes.length} 集</div>` +
        `<div class="episode-grid" style="--ep-cols:${cols}">${chips}</div>`;
}

function selectEpisode(index) {
    const episode = episodes[index];
    if (!episode) return;
    if (episode.id) {
        currentEpisodeId = episode.id;
        renderEpisodes();
        nativeCall('webviewExecuteScript', 'player-webview', 'tvCommand("clickElement",' + JSON.stringify(episode.id) + ')');
    } else if (episode.url) {
        nativeCall('webviewExecuteScript', 'player-webview', 'tvCommand("navigate",' + JSON.stringify(episode.url) + ')');
    }
}

function switchSidebarMode(mode) {
    sidebarMode = mode;
    const isChannel = mode === 'channel';
    document.getElementById('channelTab').classList.toggle('active', isChannel);
    document.getElementById('episodeTab').classList.toggle('active', !isChannel);
    document.getElementById('programsPanel').style.display = isChannel ? '' : 'none';
    document.getElementById('episodesPanel').style.display = isChannel ? 'none' : '';
    if (!isChannel) renderEpisodes();
}

renderEpisodes();
syncSidebarOffset();
loadChannels();

if (typeof onLayoutUpdate === 'undefined') {
    window.onLayoutUpdate = function (info) { };
}