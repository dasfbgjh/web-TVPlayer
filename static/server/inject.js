(function () {
    'use strict';

    const VIDEO_POLL_INTERVAL = 500;// 视频状态轮询间隔
    const MENU_CHECK_INTERVAL = 1000;// 菜单检查间隔时间
    const COMMAND_PUSH_DELAY = 120;// 命令执行后首次回推延迟
    const COMMAND_PUSH_SETTLE = 600;// 命令生效后补充回推延迟
    const RETRY_DELAY_MIN = 300;// 流水线重试最短延迟
    const RETRY_DELAY_MAX = 1000;// 流水线重试最长延迟

    let currentVideo = null;// 当前播放的视频元素
    let currentRule = null;// 当前匹配的规则元素
    let unmuteBlocked = false;// 浏览器因缺少用户手势拒绝取消静音

    /**
     * 安全取消静音：无用户手势时浏览器会拒绝并强制暂停视频，
     * 此时标记为不可取消静音并恢复静音播放，避免反复打断播放。
     */
    function tryUnmute(video) {
        if (!video || !video.muted || unmuteBlocked) return;
        const wasPlaying = !video.paused;
        video.muted = false;
        if (wasPlaying && video.paused) {
            unmuteBlocked = true;
            video.muted = true;
            const p = video.play();
            if (p && p.catch) p.catch(() => { });
        }
    }

    const defaultRule = {
        name: 'default',
        match: () => true,
        preprocess: () => true,
        findVideo: () => {
            let video = document.querySelector('video') ||
                document.querySelector('._video_player') ||
                document.querySelector('.vjs-tech');
            if (!video) {
                let vs = document.getElementsByTagName('video');
                if (vs.length == 1) video = vs[0];
            }
            return video;
        },
        playFullscreen: () => {
            const video = currentVideo;
            if (!video) return false;
            if (video.requestFullscreen)
                video.requestFullscreen();
            return true;
        },
        postprocess: () => { },
        tryAutoplay: () => {
            const video = currentVideo;
            if (!video) return false;
            if (video.paused) {
                video.muted = true;
                const p = video.play();
                if (p && p.then) {
                    p.then(() => {
                        tryUnmute(video);
                    }).catch(() => { });
                }
            } else {
                tryUnmute(video);
            }
            return true;
        },
        getVideoInfo: () => {
            const video = currentVideo;
            if (!video) return null;
            return {
                duration: video.duration,
                currentTime: video.currentTime,
                paused: video.paused,
                volume: video.volume,
                playbackRate: video.playbackRate,
                videoWidth: video.videoWidth,
                videoHeight: video.videoHeight
            };
        },
        getEpisodeList: () => [],
        getQualityList: () => {
            const qualities = [];
            const push = (el, name) => {
                const text = (name === undefined ? el.textContent : name).trim().replace(/\s+/g, ' ');
                if (!text) return;
                qualities.push({
                    id: ensureElementId(el, 'tv-q-'),
                    name: text,
                    active: isSelectedElement(el)
                });
            };

            document.querySelectorAll('[id^="xhz-"]').forEach(el => push(el));
            if (qualities.length > 0) return qualities;

            document.querySelectorAll('.vjs-playback-quality .vjs-menu-item, .bpx-player-ctrl-quality-menu-item, .quality-item').forEach(el => push(el));
            if (qualities.length > 0) return qualities;

            collectMenuItems(QUALITY_TEXT, 12, 2).forEach(el => push(el));
            return qualities;
        },
        getRateList: () => {
            const rates = [];
            const push = (el, name) => {
                const text = (name === undefined ? el.textContent : name).trim().replace(/\s+/g, ' ');
                if (!text) return;
                rates.push({
                    id: ensureElementId(el, 'tv-rate-'),
                    name: text,
                    active: isSelectedElement(el)
                });
            };

            document.querySelectorAll('[id^="xrate-"]').forEach(el => push(el));
            if (rates.length > 0) return rates;

            document.querySelectorAll('.vjs-playback-rate .vjs-menu-item, .bpx-player-ctrl-playbackrate-menu-item, .rate-item').forEach(el => push(el));
            if (rates.length > 0) return rates;

            collectMenuItems(RATE_TEXT, 8, 2).forEach(el => push(el));
            if (rates.length > 0) return rates;

            const presets = [0.5, 0.75, 1, 1.25, 1.5, 2];
            const current = currentVideo ? currentVideo.playbackRate : 1;
            return presets.map(v => ({
                id: '',
                name: v + 'x',
                rate: v,
                active: Math.abs(v - current) < 0.01
            }));
        },
        executeCommand: (msg) => {
            const video = currentVideo;
            switch (msg.action) {
                case 'play': video?.play(); break;
                case 'pause': video?.pause(); break;
                case 'seek': if (video) video.currentTime = msg.time; break;
                case 'volume': if (video) { video.volume = msg.volume; tryUnmute(video); } break;
                case 'rate': if (video) video.playbackRate = msg.rate; break;
                case 'clickElement':
                    const el = document.getElementById(msg.elementId);
                    if (el) el.click();
                    break;
                case 'navigate':
                    window.location.href = msg.url;
                    break;
            }
        }
    };

    const [pushRule, PLATFORM_RULES] = (function () {
        const rules = [];

        function pushRule(name) {
            const r = {
                name: name,
                match: null,
                preprocess: null,
                findVideo: null,
                playFullscreen: null,
                refreshFullscreen: null,
                postprocess: null,
                tryAutoplay: null,
                getVideoInfo: null,
                getEpisodeList: null,
                getQualityList: null,
                getRateList: null,
                executeCommand: null
            };
            rules.push(r);
            return r;
        }
        return [pushRule, rules]
    })();
    // ============================
    let rule = pushRule('yangshipin');
    rule.match = function (url) { return url.includes('yangshipin.cn'); }
    rule.playFullscreen = function () {
        const btn = document.querySelector('.videoFull');
        if (btn) btn.click();
        return true;
    }
    rule.postprocess = function () {
        const yFull = document.querySelector('.y-full');
        if (yFull) yFull.remove();
    }

    // ============================
    rule = pushRule('cctv-live');
    rule.match = function (url) { return url.includes('tv.cctv.com/live'); }
    rule.playFullscreen = function (video) {
        if (video) video.classList.add('tv-video-full');
        return true;
    }
    rule.postprocess = function () {
        var el = document.querySelector('.phone');
        if (el) el.remove();
        el = document.querySelector('.nav_wrapper_bg');
        if (el) el.remove();
        el = document.querySelector('.header_nav');
        if (el) el.remove();
        el = document.querySelector('.retrieve');
        if (el) el.remove();
        el = document.querySelector('.kj');
        if (el) el.remove();
    }

    // ============================
    rule = pushRule('cctvideo');
    rule.match = function (url) { return url.includes('tv.cctv.com/') && !url.includes('/live'); }
    rule.playFullscreen = function (video) {
        if (video) video.classList.add('tv-video-full');
        return true;
    }
    rule.getEpisodeList = function () {
        const table = document.getElementById('prolist');
        if (!table) return defaultRule.getEpisodeList();
        const episodes = [];
        Array.prototype.slice.call(table.querySelectorAll('td')).forEach(td => {
            const a = td.querySelector('a');
            const href = a ? a.getAttribute('href') : '';
            if (!href) return;
            const m = (td.getAttribute('title') || '').match(/第\s*([0-9]+)\s*集/);
            if (!m) return;
            const id = 'tv-ep-cctv-' + m[1];
            td.id = id;
            episodes.push({
                id: id,
                title: '第' + m[1] + '集',
                url: new URL(href, location.origin).href,
                active: td.classList.contains('cur')
            });
        });
        if (episodes.length === 0) return defaultRule.getEpisodeList();
        return episodes;
    }
    rule.executeCommand = function (msg) {
        if (msg.action !== 'clickElement') return defaultRule.executeCommand(msg);
        const el = document.getElementById(msg.elementId);
        if (!el) return;
        const a = el.tagName === 'A' ? el : el.querySelector('a');
        const href = a ? a.getAttribute('href') : '';
        if (href) {
            window.location.href = new URL(href, location.origin).href;
            return;
        }
        if (a) a.click();
    }
    rule.postprocess = function () {
        var el = document.querySelector('.retrieve');
        if (el) el.remove();
        el = document.querySelector('.gwA18043_ind01');
        if (el) el.remove();
        el = document.querySelector('.XUQIU18897_fuceng');
        if (el) el.remove();
        el = document.querySelector('.header_nav');
        if (el) el.remove();
        el = document.querySelector('.nav_wrapper_bg');
        if (el) el.remove();
    }

    // ============================
    rule = pushRule('bestv');
    rule.match = function (url) { return url.includes('bestv.com.cn'); }
    rule.playFullscreen = function () {
        const el = document.querySelector('.video-js') || document.querySelector('video');
        if (el) el.classList.add('tv-video-full');
        const vjsCtrl = document.querySelector('.vjs-fullscreen-control');
        if (vjsCtrl) vjsCtrl.click();
        return true;
    }

    function ensureXiguaFullscreen() {
        document.documentElement.classList.add('tv-fs-xigua');
        if (currentVideo && currentVideo.classList) currentVideo.classList.add('tv-video-full');
    }

    // ============================
    rule = pushRule('xigua');
    rule.match = function (url) { return url.includes('ixigua.com'); }
    rule.preprocess = function () {
        injectPlatformStyle('tv-xigua-override', `
            html.tv-fs-xigua:not(#_):not(#_), html.tv-fs-xigua body:not(#_):not(#_) {
                background: #000 !important;
            }
            html.tv-fs-xigua video:not(#_):not(#_) {
                position: fixed !important;
                z-index: 9999998 !important;
                top: 0 !important;
                left: 0 !important;
                width: 100vw !important;
                height: 100vh !important;
                max-width: none !important;
                max-height: none !important;
                background: #000 !important;
                transform: none !important;
            }
            html.tv-fs-xigua .xgplayer-container:not(#_):not(#_),
            html.tv-fs-xigua .xgplayer:not(#_):not(#_) {
                position: fixed !important;
                z-index: 9999990 !important;
                top: 0 !important;
                left: 0 !important;
                width: 100vw !important;
                height: 100vh !important;
                max-width: none !important;
                max-height: none !important;
                padding-top: 0 !important;
                margin: 0 !important;
                transform: none !important;
                background: #000 !important;
            }
        `);
        if (document.querySelector('video')) return true;
        const el = document.querySelector('.big-card-button');
        if (el) el.click();
        return false;
    }
    rule.getEpisodeList = function () {
        const items = Array.prototype.slice.call(document.querySelectorAll('a.episode-items-tv'));
        if (items.length === 0) return defaultRule.getEpisodeList();
        const episodes = [];
        const seen = new Set();
        items.forEach(el => {
            const n = el.textContent.trim();
            if (!/^[0-9]+$/.test(n)) return;
            const href = el.getAttribute('href');
            if (!href || seen.has(n)) return;
            seen.add(n);
            el.id = 'tv-ep-xigua-' + n;
            episodes.push({
                id: el.id,
                title: '第' + n + '集',
                url: new URL(href, location.origin).href,
                active: /(^|\s)active(\s|$)/.test(el.className)
            });
        });
        return episodes;
    }
    rule.executeCommand = function (msg) {
        if (msg.action !== 'clickElement') return defaultRule.executeCommand(msg);
        const el = document.getElementById(msg.elementId);
        if (!el) return;
        const href = el.getAttribute('href');
        if (href) {
            window.location.href = new URL(href, location.origin).href;
            return;
        }
        el.click();
    }
    rule.playFullscreen = function () {
        var video = currentVideo;
        if (!video) return false;
        ensureXiguaFullscreen();
        setTimeout(() => {
            video.play();
        }, 1000);
        return true;
    }
    rule.refreshFullscreen = function () {
        if (!currentVideo) return;
        ensureXiguaFullscreen();
    }

    // ============================
    rule = pushRule('qq');
    rule.match = function (url) { return url.includes('v.qq.com'); }
    rule.playFullscreen = function () {
        const btn = document.querySelector('.txp_btn_fake');
        if (btn) btn.click();
        return true;
    }
    rule.postprocess = function () {
        setTimeout(() => {
            const container = document.querySelector('.txp_videos_container');
            if (container) {
                container.style.cssText = 'left:0;top:0;width:100%;height:100%;position:fixed;z-index:99990;';
            }
            const mask = document.querySelector('.txp_full_screen_pause-player-mask');
            if (mask) {
                mask.style.cssText = 'left:0;top:0;width:100%;height:100%;';
            }
        }, 3000);
    }

    // ============================
    rule = pushRule('youku');
    rule.match = function (url) { return url.includes('v.youku.com'); }
    rule.playFullscreen = function () {
        const btn = document.querySelector('#webfullscreen-icon');
        if (btn) btn.click();
        return true;
    }

    // ============================
    rule = pushRule('iqiyi');
    rule.match = function (url) { return url.includes('iqiyi.com'); }
    rule.findVideo = function () {
        return document.querySelector('.inner-video');
    }
    rule.preprocess = function () {
        injectPlatformStyle('tv-iqiyi-override', `
            html.iq-fs:not(#_):not(#_), html.iq-fs body:not(#_):not(#_) {
                background: #000 !important;
            }
            html.iq-fs .tv-iq-full:not(#_):not(#_) {
                position: fixed !important;
                z-index: 9999990 !important;
                top: 0 !important;
                left: 0 !important;
                width: 100vw !important;
                height: 100vh !important;
                max-width: none !important;
                max-height: none !important;
                margin: 0 !important;
                transform: none !important;
                overflow: visible !important;
                background: #000 !important;
            }
            html.iq-fs video.inner-video:not(#_):not(#_) {
                position: fixed !important;
                z-index: 9999999 !important;
                top: 0 !important;
                left: 0 !important;
                width: 100vw !important;
                height: 100vh !important;
                max-width: none !important;
                max-height: none !important;
                transform: none !important;
                background: #000 !important;
                object-fit: contain !important;
            }
        `);
        return true;
    }
    function ensureIqiyiFullscreen() {
        const video = document.querySelector('.inner-video');
        if (video && video !== currentVideo) currentVideo = video;
        if (!currentVideo) return;
        document.documentElement.classList.add('iq-fs');
        currentVideo.classList.add('tv-video-full');
        let p = currentVideo.parentElement;
        while (p && p !== document.body) {
            if (p.classList && (p.classList.contains('iqp-player') || p.classList.contains('iqp-player-videolayer'))) {
                p.classList.add('tv-iq-full');
            }
            p = p.parentElement;
        }
    }
    rule.playFullscreen = function () {
        if (!currentVideo) return false;
        ensureIqiyiFullscreen();
        return true;
    }
    rule.refreshFullscreen = function () {
        ensureIqiyiFullscreen();
    }
    rule.postprocess = function () {
        const AD_SPEED = 16;
        let adActive = false;
        let savedRate = 1;
        setInterval(() => {
            const video = currentVideo;
            if (!video) return;
            const box = document.querySelector('.adUIBox');
            const cd = box ? box.querySelector('.cd-time') : null;
            const text = cd ? cd.textContent.trim() : '';
            if (text.indexOf('跳过') >= 0 && text.indexOf('后可跳过') < 0) cd.click();
            const timed = text !== '' && text.indexOf('跳过') < 0;
            if (timed) {
                if (!adActive) {
                    adActive = true;
                    if (video.playbackRate !== AD_SPEED) savedRate = video.playbackRate || 1;
                }
                if (video.playbackRate !== AD_SPEED) video.playbackRate = AD_SPEED;
            } else if (adActive) {
                adActive = false;
                video.playbackRate = savedRate;
            }
        }, 200);
    }
    rule.getEpisodeList = function () {
        const more = document.querySelector('[class*="episodes_checkMoreBtn"]');
        const items = () => Array.prototype.slice.call(document.querySelectorAll('[class*="episodesNew_item"]'));
        const total = more ? Number((more.textContent.match(/[0-9]+/) || [0])[0]) : 0;
        if (more && total > 0 && items().length < total) more.click();

        const episodes = [];
        const seen = new Set();
        items().forEach(el => {
            if (!el.offsetParent) return;
            const m = (el.getAttribute('data-ai-entity') || '').match(/第\s*([0-9]+)\s*集/);
            if (!m) return;
            const title = '第' + m[1] + '集';
            if (seen.has(title)) return;
            seen.add(title);
            el.id = 'tv-ep-iqiyi-' + m[1];
            episodes.push({
                id: el.id,
                title: title,
                url: '',
                active: /episodes_playingItem/.test(el.className)
            });
        });
        if (episodes.length > 0) return episodes;
        return defaultRule.getEpisodeList();
    }
    rule.executeCommand = function (msg) {
        if (msg.action !== 'clickElement') return defaultRule.executeCommand(msg);
        let el = document.getElementById(msg.elementId);
        if (!el) {
            const m = /^tv-ep-iqiyi-([0-9]+)$/.exec(msg.elementId || '');
            if (m) {
                el = Array.prototype.slice.call(document.querySelectorAll('[class*="episodesNew_item"]'))
                    .find(item => (item.getAttribute('data-ai-entity') || '').replace(/\s+/g, '') === '第' + m[1] + '集');
            }
        }
        if (el) el.click();
    }

    // ============================
    rule = pushRule('mgtv-live');
    rule.match = function (url) { return url.includes('mgtv.com/live'); }
    rule.preprocess = function () {
        return selectMgtvChannelByTag();
    }
    rule.playFullscreen = async function () {
        const video = currentVideo;
        if (!video) return false;
        setTimeout(() => {
            video.requestFullscreen();
        }, 2000);
        return true;
    }

    // ============================
    rule = pushRule('jstv');
    rule.match = function (url) { return url.includes('live.jstv.com'); }
    rule.playFullscreen = function () {
        document.body.style.position = 'fixed';
        const video = document.querySelector('video');
        if (video) video.classList.add('tv-video-full');
        return true;
    }
    rule.postprocess = function () {
        selectByTagText({
            itemSelector: '#programMain .swiper-slide',
            textSelector: '.title',
            activeClass: 'active',
            clickSelector: '#programMain .title'
        });
    }

    // ============================
    rule = pushRule('kankanews');
    rule.match = function (url) { return url.includes('live.kankanews.com'); }
    rule.playFullscreen = function () {
        const video = document.querySelector('video');
        if (video) {
            video.classList.add('tv-video-full');
            video.style.width = '100vw';
            video.style.height = '100vh';
        }
        return true;
    }
    rule.postprocess = function () {
        selectByTagText({
            itemSelector: '.channel-list li',
            textSelector: 'span',
            activeClass: 'active'
        });
    }

    // ============================
    rule = pushRule('btime');
    rule.match = function (url) { return url.includes('btime.com'); }
    rule.playFullscreen = function () {
        document.body.style.position = 'fixed';
        const video = document.querySelector('video');
        if (video) video.classList.add('tv-video-full');
        return true;
    }
    rule.postprocess = function () {
        selectByTagIndex('.right_list li');
    }

    // ============================
    rule = pushRule('hbtv');
    rule.match = function (url) { return url.includes('web.cmc.hebtv.com'); }
    rule.postprocess = function () {
        let el = document.querySelector('.control-content');
        if (el) el.remove();
        el = document.querySelector('.downApp');
        if (el) el.remove();
        el = document.querySelector('.goIndex');
        if (el) el.remove();
    }

    // ============================
    rule = pushRule('nmtv');
    rule.match = function (url) { return url.includes('nmtv.cn'); }
    rule.playFullscreen = function () {
        const video = document.querySelector('video');
        if (video) {
            video.classList.add('tv-video-full');
            video.style.width = '100vw';
            video.style.height = '100vh';
        }
        return true;
    }
    rule.postprocess = function () {
        selectByTagText({
            itemSelector: '.tv-dete .c-label',
            activeClass: 'active'
        });
    }

    // ============================
    rule = pushRule('fengshows');
    rule.match = function (url) { return url.includes('fengshows.com'); }
    rule.preprocess = function () {
        const cookieBtn = document.querySelector('.fs-cookies-dialog-ok-btn');
        if (cookieBtn) cookieBtn.click();
        const mutedIcon = document.querySelector('.vjs-icon-muted');
        if (mutedIcon) mutedIcon.click();
        return true;
    }
    rule.playFullscreen = function () {
        document.body.style.position = 'fixed';
        const fsVideo = document.querySelector('.fs-video');
        if (fsVideo) fsVideo.classList.add('tv-video-full');
        return true;
    }
    rule.postprocess = function () {
        const ctrlBar = document.querySelector('.vjs-controlbar');
        if (ctrlBar) ctrlBar.style.display = 'none';
        const errorModal = document.querySelector('.vjs-error-modal');
        if (errorModal) errorModal.style.display = 'none';
        selectByTagIndex('.fs-live-banner-cluster-schedule-station');
    }

    // ============================
    rule = pushRule('lcxw');
    rule.match = function (url) { return url.includes('lcxw.cn'); }
    rule.playFullscreen = function () {
        document.body.style.position = 'fixed';
        const player = document.querySelector('#live-player');
        if (player) {
            player.classList.add('tv-video-full');
            player.style.width = '100vw';
            player.style.height = '100vh';
            player.querySelectorAll(':scope > *').forEach(child => {
                child.style.width = '100%';
                child.style.height = '100%';
                child.querySelectorAll(':scope > *').forEach(gc => {
                    gc.style.width = '100%';
                    gc.style.height = '100%';
                });
            });
        }
        return true;
    }
    rule.postprocess = function () {
        selectByTagIndex('.item-wp');
    }

    // ============================
    rule = pushRule('jlntv');
    rule.match = function (url) { return url.includes('jlntv.cn'); }
    rule.playFullscreen = function () {
        document.body.style.position = 'fixed';
        const player = document.querySelector('#live-player');
        if (player) {
            player.classList.add('tv-video-full');
            player.style.width = '100vw';
            player.style.height = '100vh';
            player.querySelectorAll(':scope > *').forEach(child => {
                child.style.width = '100%';
                child.style.height = '100%';
                child.querySelectorAll(':scope > *').forEach(gc => {
                    gc.style.width = '100%';
                    gc.style.height = '100%';
                });
            });
        }
        return true;
    }
    rule.postprocess = function () {
        selectByTagIndex('.item-wp');
    }

    // ============================
    rule = pushRule('guangdianyun');
    rule.match = function (url) { return url.includes('guangdianyun.tv'); }
    rule.playFullscreen = function () {
        document.body.style.position = 'fixed';
        const video = document.querySelector('video');
        if (video) {
            video.classList.add('tv-video-full');
            video.style.position = 'fixed';
        }
        return true;
    }
    rule.postprocess = function () {
        const mobileNum = document.querySelector('.mobile-num');
        if (mobileNum) mobileNum.remove();
    }

    // ============================
    rule = pushRule('bili');
    rule.match = function (url) { return url.includes('bilibili.com/bangumi'); }
    let biliEpisodes = null;
    let biliSeasonId = '';
    let biliLoading = false;
    let biliQuery = '';
    rule.preprocess = function () {
        const path = biliParsePath();
        if (path) biliLoadSeason(path.type === 'ep' ? 'ep_id=' + path.id : 'season_id=' + path.id);
        return true;
    }
    rule.getEpisodeList = function () {
        const path = biliParsePath();
        if (!path) return defaultRule.getEpisodeList();
        const needLoad = !biliEpisodes ||
            (path.type === 'ep' && !biliEpisodes.some(e => e.epId === path.id)) ||
            (path.type === 'ss' && biliSeasonId !== path.id);
        if (needLoad) {
            biliLoadSeason(path.type === 'ep' ? 'ep_id=' + path.id : 'season_id=' + path.id);
            const domList = biliDomList();
            return domList.length > 0 ? domList : defaultRule.getEpisodeList();
        }
        return biliHostList();
    }
    rule.executeCommand = function (msg) {
        if (msg.action !== 'clickElement') return defaultRule.executeCommand(msg);
        const id = msg.elementId || '';
        const epMatch = /^tv-ep-bili-([0-9]+)$/.exec(id);
        if (epMatch) {
            const ep = biliEpisodes && biliEpisodes.find(e => e.epId === epMatch[1]);
            const btn = ep && ep.num ? biliFindRow(ep.num) : null;
            if (btn) {
                btn.click();
                return;
            }
            window.location.href = 'https://www.bilibili.com/bangumi/play/ep' + epMatch[1];
            return;
        }
        const rowMatch = /^tv-ep-bili-row-([0-9]+)$/.exec(id);
        if (rowMatch) {
            const btn = biliFindRow(rowMatch[1]);
            if (btn) {
                btn.click();
                return;
            }
            const link = biliFindNumberLink(rowMatch[1]);
            if (link) {
                window.location.href = link.href;
                return;
            }
        }
        const el = document.getElementById(id);
        if (el) el.click();
    }
    rule.playFullscreen = function () {
        const el = document.querySelector('#bilibili-player-wrap');
        if (el) {
            el.classList.add('tv-video-full');
            el.style.paddingRight = '0';
        }
        const sendBar = document.querySelector('.bpx-player-sending-bar');
        if (sendBar) sendBar.style.display = 'none';
        return true;
    }
    rule.postprocess = async function () {
        var el = document.querySelector('.bpx-player-row-dm-wrap');
        if (el) el.remove();

        const rm = async function (name) {
            let el = document.querySelector(name);
            if (el) {
                el.remove();
                return true;
            }
            await new Promise(r => setTimeout(r, 1000));
            return false;
        };

        for (let i = 0; i < 3; i++) {
            if (!await rm('.bili-header__menu.is-zh.bili-header__bar'))
                continue;
            if (!await rm('.v-popover-content'))
                continue;
            if (!await rm('.bpx-player-toast-wrap'))
                continue;
            break;
        }
    }

    function biliParsePath() {
        const m = /\/bangumi\/play\/(ep|ss)([0-9]+)/.exec(location.pathname);
        if (!m) return null;
        return { type: m[1], id: m[2] };
    }

    function biliLoadSeason(query) {
        if (biliLoading || biliQuery === query) return;
        biliQuery = query;
        biliLoading = true;
        fetch('https://api.bilibili.com/pgc/view/web/season?' + query, { credentials: 'include' })
            .then(r => r.json())
            .then(j => {
                const res = j && j.result;
                if (!res || !Array.isArray(res.episodes)) return;
                biliSeasonId = String(res.season_id || '');
                biliEpisodes = res.episodes.filter(e => !e.is_view_hide).map(e => {
                    const num = /^[0-9]+$/.test(String(e.title || '').trim()) ? String(e.title).trim() : '';
                    const long = String(e.long_title || '').trim();
                    return {
                        epId: String(e.ep_id || e.id),
                        num: num,
                        title: num ? '第' + num + '集' + (long ? ' ' + long : '') : (long || String(e.title || ''))
                    };
                });
            })
            .catch(() => { biliQuery = ''; })
            .then(() => { biliLoading = false; });
    }

    function biliHostList() {
        const path = biliParsePath();
        const urlEp = path && path.type === 'ep' ? path.id : '';
        let activeNum = '';
        if (!urlEp) {
            const row = document.querySelector('[class*="episodeRowActive"]');
            const m = /第\s*([0-9]+)\s*集/.exec(row ? (row.getAttribute('title') || row.textContent || '') : '');
            if (m) activeNum = m[1];
        }
        return biliEpisodes.map(e => ({
            id: 'tv-ep-bili-' + e.epId,
            title: e.title,
            url: 'https://www.bilibili.com/bangumi/play/ep' + e.epId,
            active: urlEp ? e.epId === urlEp : (activeNum !== '' && e.num === activeNum)
        }));
    }

    function biliRows() {
        return Array.prototype.slice.call(document.querySelectorAll('button[class*="episodeRow__"]'));
    }

    function biliFindRow(num) {
        const re = new RegExp('第\\s*' + num + '\\s*集');
        const rows = biliRows();
        for (let i = 0; i < rows.length; i++) {
            if (re.test(rows[i].getAttribute('title') || rows[i].textContent || '')) return rows[i];
        }
        return null;
    }

    function biliFindNumberLink(num) {
        const links = Array.prototype.slice.call(document.querySelectorAll('a[class*="EpisodeVirtualList_numberItem"]'));
        for (let i = 0; i < links.length; i++) {
            if (links[i].textContent.trim() === num) return links[i];
        }
        return null;
    }

    function biliDomList() {
        const episodes = [];
        const seen = new Set();
        biliRows().forEach(el => {
            const text = (el.getAttribute('title') || el.textContent || '').trim().replace(/\s+/g, ' ');
            const m = /第\s*([0-9]+)\s*集/.exec(text);
            if (!m || seen.has(m[1])) return;
            seen.add(m[1]);
            el.id = 'tv-ep-bili-row-' + m[1];
            episodes.push({
                id: el.id,
                title: text,
                url: '',
                active: /episodeRowActive/.test(el.className)
            });
        });
        return episodes;
    }


    const QUALITY_TEXT = /^(4K|2K|1080[PI]|720P|540P|480P|360P|HDR|杜比|原画|蓝光|超清|高清|标清|流畅|自动|智能)/i;
    const RATE_TEXT = /^(0\.25|0\.5|0\.75|1\.0|1\.25|1\.5|1\.75|2\.0|3\.0)(x|X|倍速)?$|^(1|2|3)(x|X|倍速)$|^倍速/;

    let elementIdSeq = 0;

    function ensureElementId(el, prefix) {
        if (!el.id) el.id = prefix + (elementIdSeq++);
        return el.id;
    }

    function isSelectedElement(el) {
        return el.classList.contains('active') ||
            el.classList.contains('is-active') ||
            el.classList.contains('selected') ||
            el.classList.contains('current') ||
            el.classList.contains('vjs-selected') ||
            el.classList.contains('bpx-state-active') ||
            el.getAttribute('aria-selected') === 'true' ||
            el.getAttribute('aria-checked') === 'true';
    }

    function pickMenuContainer(items, minCount) {
        if (items.length < minCount) return null;
        const counts = new Map();
        items.forEach(el => {
            let node = el.parentElement;
            for (let d = 0; d < 6 && node; d++) {
                counts.set(node, (counts.get(node) || 0) + 1);
                node = node.parentElement;
            }
        });
        const broad = new Set();
        counts.forEach((c, node) => {
            if (c < minCount) return;
            let p = node.parentElement;
            while (p) {
                broad.add(p);
                p = p.parentElement;
            }
        });
        let container = null;
        let best = 0;
        counts.forEach((c, node) => {
            if (c < minCount || broad.has(node)) return;
            if (c > best) {
                best = c;
                container = node;
            }
        });
        return container;
    }

    function collectMenuItems(regex, maxLen, minCount) {
        const items = [];
        const seenText = new Set();
        document.querySelectorAll('a, div, li, span, button').forEach(el => {
            const t = (el.textContent || '').trim().replace(/\s+/g, ' ');
            if (!t || t.length > maxLen) return;
            if (!regex.test(t)) return;
            if (seenText.has(t)) return;
            seenText.add(t);
            items.push(el);
        });
        const container = pickMenuContainer(items, minCount);
        if (!container) return [];
        return items.filter(el => container.contains(el));
    }

    function getQueryParams() {
        const params = new URLSearchParams(window.location.search);
        const result = {};
        params.forEach((value, key) => { result[key] = value; });
        return result;
    }

    function selectMgtvChannelByTag() {
        const tag = getQueryParams()['tag'];
        if (!tag) return false;
        console.log('[tv] mgtv-live tag:', tag);

        function trySelect() {
            const links = document.querySelectorAll('.channels .list a');
            for (const link of links) {
                if (link.textContent.includes(tag)) {
                    console.log('[tv] mgtv-live select channel:', link.textContent.trim());
                    link.click();
                    return true;
                }
            }
            return false;
        }

        if (trySelect()) return true;

        const tabs = document.querySelectorAll('.tabs .item');
        if (tabs.length > 0) {
            (async function clickTabsWithDelay() {
                for (let i = 0; i < tabs.length; i++) {
                    if (!tabs[i].classList.contains('selected')) {
                        tabs[i].click();
                        await new Promise(r => setTimeout(r, 300));
                    }
                    if (trySelect()) return true;
                }
            })();
        }
        return false;
    }

    function selectByTagText(options) {
        const tag = getQueryParams()['tag'];
        if (!tag) return;
        console.log('[tv] selectByTagText tag:', tag);

        const items = document.querySelectorAll(options.itemSelector);
        let tagIndex = -1;
        let currentIndex = -1;

        items.forEach((item, i) => {
            const text = options.textSelector
                ? (item.querySelector(options.textSelector)?.textContent.trim() || '')
                : item.textContent.trim();
            if (item.classList.contains(options.activeClass)) {
                currentIndex = i;
            }
            if (text === tag) {
                tagIndex = i;
            }
        });

        if (tagIndex >= 0 && tagIndex !== currentIndex) {
            if (options.clickSelector) {
                const clickItems = document.querySelectorAll(options.clickSelector);
                if (clickItems[tagIndex]) clickItems[tagIndex].click();
            } else {
                items[tagIndex].click();
            }
            console.log('[tv] selectByTagText clicked index:', tagIndex);
        }
    }

    function selectByTagIndex(selector) {
        const tag = getQueryParams()['tag'];
        if (!tag) return;
        const index = Number(tag);
        if (isNaN(index)) return;
        console.log('[tv] selectByTagIndex tag:', tag, 'index:', index);

        const items = document.querySelectorAll(selector);
        let currentIndex = -1;
        items.forEach((item, i) => {
            if (item.classList.contains('active') || item.classList.contains('is-active')) {
                currentIndex = i;
            }
        });

        if (index !== currentIndex && items[index]) {
            items[index].click();
            console.log('[tv] selectByTagIndex clicked index:', index);
        }
    }

    function getRuleMethod(name) {
        return currentRule[name] || defaultRule[name];
    }

    function sendToHost(type, data) {
        if (window.native && window.native.sendIpcMessage) {
            window.native.sendIpcMessage(['tv-main'], { type, data });
        }
    }

    function injectStyles() {
        const css = document.createElement('style');
        css.id = 'tv-override';
        css.textContent = `
            html:not(#_):not(#_), body:not(#_):not(#_) { 
                overflow: hidden !important; 
                margin: 0 !important; 
                padding: 0 !important; 
            }
            .tv-video-full.tv-video-full.tv-video-full {
                position: fixed !important;
                z-index: 9999999 !important;
                width: 100vw !important;
                height: 100vh !important;
                top: 0 !important;
                left: 0 !important;
                right: 0 !important;
                bottom: 0 !important;
                background-color: rgb(0, 0, 0) !important;
                overflow: hidden !important;
                transform: none !important;
                -webkit-transform: none !important;
                -moz-transform: none !important;
                -ms-transform: none !important;
                -o-transform: none !important;
            }
            .tv-hide.tv-hide.tv-hide {
                display: none !important;
                visibility: hidden !important;
                opacity: 0 !important;
                pointer-events: none !important;
                height: 0 !important;
                width: 0 !important;
                overflow: hidden !important;
                margin: 0 !important;
                padding: 0 !important;
                border: none !important;
                position: absolute !important;
                z-index: -1 !important;
            }
            video:not(#_):not(#_)::-webkit-media-controls { display: none !important; }
            video:not(#_):not(#_)::-webkit-media-controls-enclosure { display: none !important; }
            video:not(#_):not(#_)::-webkit-media-controls-panel { display: none !important; }
            video:not(#_):not(#_)::-webkit-media-controls-play-button { display: none !important; }
        `;
        const target = document.head || document.documentElement;
        target.appendChild(css);
    }

    function injectPlatformStyle(id, cssText) {
        if (document.getElementById(id)) return;
        const css = document.createElement('style');
        css.id = id;
        css.textContent = cssText;
        const target = document.head || document.documentElement;
        target.appendChild(css);
    }

    function hideByClass(selectors) {
        selectors.forEach(s => {
            document.querySelectorAll(s).forEach(el => {
                el.classList.add('tv-hide');
            });
        });
    }

    async function runPipeline() {
        const steps = [
            {
                name: 'preprocess',
                fn: () => getRuleMethod('preprocess')()
            },
            {
                name: 'findVideo',
                fn: async () => {
                    currentVideo = await getRuleMethod('findVideo')();
                    return currentVideo;
                }
            },
            {
                name: 'playFullscreen',
                fn: () => {
                    currentVideo.classList.add('tv-video-full');
                    return getRuleMethod('playFullscreen')(currentVideo)
                },
            },
            {
                name: 'postprocess',
                fn: async () => {
                    await getRuleMethod('postprocess')(currentVideo);
                    return true;
                }
            }
        ];
        for (const step of steps) {
            let attempt = 0;
            while (true) {
                try {
                    const result = await step.fn();
                    if (result) {
                        console.log('[tv] pipeline:', step.name, 'ok');
                        break;
                    }
                } catch (e) {
                    console.log('[tv] pipeline:', step.name, 'error:', e.message);
                }
                attempt++;
                const delay = attempt <= 3 ? RETRY_DELAY_MIN : (attempt <= 8 ? 500 : RETRY_DELAY_MAX);
                console.debug('[tv] pipeline:', step.name, 'retry', window.location.href);
                await new Promise(r => setTimeout(r, delay));
            }
        }
        getRuleMethod('tryAutoplay')();
        startMonitoring();
    }

    let lastMenuSignature = '';

    function pushVideoInfo() {
        if (!currentVideo) return;
        const refreshFullscreen = getRuleMethod('refreshFullscreen');
        if (refreshFullscreen) refreshFullscreen();
        tryUnmute(currentVideo);
        sendToHost('videoInfo', getRuleMethod('getVideoInfo')());
    }

    function pushMenus(force) {
        const episodes = getRuleMethod('getEpisodeList')();
        const qualities = getRuleMethod('getQualityList')();
        const rates = getRuleMethod('getRateList')();
        const signature = JSON.stringify([episodes, qualities, rates]);
        if (!force && signature === lastMenuSignature) return;
        lastMenuSignature = signature;
        sendToHost('episodes', episodes);
        sendToHost('qualities', qualities);
        sendToHost('rates', rates);
    }

    function scheduleStatePush() {
        pushVideoInfo();
        setTimeout(() => pushMenus(true), COMMAND_PUSH_DELAY);
        setTimeout(() => {
            pushMenus(true);
            pushVideoInfo();
        }, COMMAND_PUSH_SETTLE);
    }

    function startMonitoring() {
        pushVideoInfo();
        pushMenus(true);
        setInterval(pushVideoInfo, VIDEO_POLL_INTERVAL);
        setInterval(() => pushMenus(), MENU_CHECK_INTERVAL);
    }

    function init() {
        injectStyles();

        ['pointerdown', 'keydown', 'touchstart'].forEach((type) => {
            document.addEventListener(type, () => {
                unmuteBlocked = false;
            }, true);
        });

        document.addEventListener('keydown', (e) => {
            const video = currentVideo;
            if (!video) return;
            switch (e.key) {
                case ' ':
                case 'Enter':
                    e.preventDefault();
                    video.paused ? video.play() : video.pause();
                    break;
                case 'ArrowLeft':
                    e.preventDefault();
                    video.currentTime -= 10;
                    break;
                case 'ArrowRight':
                    e.preventDefault();
                    video.currentTime += 10;
                    break;
                case 'ArrowUp':
                    e.preventDefault();
                    video.volume = Math.min(1, video.volume + 0.1);
                    break;
                case 'ArrowDown':
                    e.preventDefault();
                    video.volume = Math.max(0, video.volume - 0.1);
                    break;
            }
        });

        window.addEventListener('message', (e) => {
            try {
                const msg = JSON.parse(e.data);
                if (msg.type === 'command') {
                    getRuleMethod('executeCommand')(msg);
                    scheduleStatePush();
                }
            } catch { }
        });

        window.tvCommand = function (action) {
            const msg = { action: action };
            const args = Array.prototype.slice.call(arguments, 1);
            switch (action) {
                case 'seek': msg.time = args[0]; break;
                case 'volume': msg.volume = args[0]; break;
                case 'rate': msg.rate = args[0]; break;
                case 'clickElement': msg.elementId = args[0]; break;
                case 'navigate': msg.url = args[0]; break;
            }
            getRuleMethod('executeCommand')(msg);
            scheduleStatePush();
        };

        currentRule = defaultRule;
        for (const rule of PLATFORM_RULES) {
            if (rule.match(window.location.href)) {
                currentRule = rule;
                break;
            }
        }
        console.log('[tv] platform:', currentRule.name, 'url:', window.location.href);
        runPipeline();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.inject = {
        currentVideo: function () {
            return currentVideo;
        },
        currentRule: function () {
            return currentRule;
        },
        defaultRule: defaultRule,
    };
})();