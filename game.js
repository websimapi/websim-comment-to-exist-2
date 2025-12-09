import { startOfWeek, endOfWeek, isWithinInterval } from 'https://esm.sh/date-fns@2.30.0';

export class Game {
    constructor() {
        this.currentUser = null;
        this.project = null;
        this.comments = [];
        this.users = new Map(); // username -> UserObject
        this.scores = new Map(); // username -> ScoreObject
        this.entityElements = new Map(); // username -> DOMElement

        // DOM Elements
        this.visualizer = document.getElementById('visualizer');
        this.leaderboardList = document.getElementById('leaderboardList');
        this.activityFeed = document.getElementById('activityFeed');
        this.cycleCountdown = document.getElementById('cycleCountdown');

        // Constants
        this.SCORE_COMMENT = 10;
        this.SCORE_MENTION_GIVEN = 5;
        this.SCORE_MENTION_RECEIVED = 20;
        this.SCORE_REACTION_RECEIVED = 10;
        this.SCORE_REACTION_GIVEN = 5;

        // Audio
        this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        this.audioEnabled = false;

        // Interaction
        window.addEventListener('click', () => {
            if (this.audioCtx.state === 'suspended') {
                this.audioCtx.resume();
            }
            this.audioEnabled = true;
        }, { once: true });
    }

    async init() {
        // 1. Get Context
        this.currentUser = await window.websim.getCurrentUser();
        this.project = await window.websim.getCurrentProject();

        this.updateUserStatusUI();
        this.setupEventListeners();
        this.startCycleTimer();

        // 2. Load Data
        await this.fetchAllComments();

        // 3. Process & Render
        this.processScores();
        this.renderLeaderboard();
        this.renderEntities();
    }

    updateUserStatusUI() {
        const el = document.getElementById('currentUserStatus');
        if (this.currentUser) {
            el.innerHTML = `
                <span class="status-dot online"></span> 
                ${this.currentUser.username}
            `;
        } else {
            el.innerHTML = `<span class="status-dot"></span> Observer`;
        }
    }

    setupEventListeners() {
        // Real-time Websim events
        window.websim.addEventListener('comment:created', (data) => {
            // Add slight delay to allow server consistency if needed, but data usually comes with event
            this.handleNewComment(data.comment);
        });

        // Post Button
        document.getElementById('postBtn').addEventListener('click', () => {
            this.postToExist();
        });

        // Tabs Logic
        document.querySelectorAll('.tab').forEach(btn => {
            btn.addEventListener('click', (e) => {
                document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
                document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

                e.target.classList.add('active');
                const targetId = e.target.dataset.tab;
                document.getElementById(targetId).classList.add('active');
            });
        });
    }

    async postToExist() {
        // Pre-fill a message, but let user edit
        const content = this.currentUser 
            ? `I am here. @${this.currentUser.username}` 
            : "I exist.";
        
        await window.websim.postComment({
            content: content
        });
    }

    async fetchAllComments() {
        let hasNext = true;
        let cursor = null;
        const allComments = [];
        const now = new Date();
        const cycleStart = startOfWeek(now, { weekStartsOn: 1 }); // Monday

        // Fetch loop
        while (hasNext) {
            try {
                const params = new URLSearchParams({ first: '100' });
                if (cursor) params.append('after', cursor);
                // We use default sort (usually newest first in API, let's verify logic)
                // If API returns newest first, 'after' cursor goes back in time.

                const response = await fetch(`/api/v1/projects/${this.project.id}/comments?${params}`);
                if (!response.ok) throw new Error('API Error');

                const data = await response.json();
                const pageComments = data.comments.data.map(c => c.comment);

                if (pageComments.length === 0) break;

                allComments.push(...pageComments);

                // Check dates
                const lastCommentDate = new Date(pageComments[pageComments.length - 1].created_at);

                // If we've reached before the cycle start, stop fetching
                if (lastCommentDate < cycleStart) {
                    hasNext = false;
                } else {
                    cursor = data.comments.meta.end_cursor;
                    hasNext = data.comments.meta.has_next_page;
                }

                // Safety limit
                if (allComments.length > 500) hasNext = false;

            } catch (e) {
                console.error("Fetch error:", e);
                hasNext = false;
            }
        }

        // Store in chronological order for processing (Oldest -> Newest)
        this.comments = allComments.reverse();
    }

    handleNewComment(comment) {
        // Add to state
        this.comments.push(comment);

        // Update Activity Feed
        this.addActivityItem(comment);
        this.playPing();

        // Re-process scores and render
        this.processScores();
        this.renderLeaderboard();
        this.updateEntity(comment.author);

        // Also check if mentions need entity updates
        const mentions = this.extractMentions(comment.raw_content || "");
        mentions.forEach(username => {
            const user = this.users.get(username);
            if (user) this.updateEntity(user);
        });
    }

    extractMentions(text) {
        if (!text) return [];
        const regex = /@(\w+)/g;
        const matches = [...text.matchAll(regex)];
        return [...new Set(matches.map(m => m[1]))];
    }

    processScores() {
        this.users.clear();
        this.scores.clear();

        // Ensure current user is in the map so they can appear on leaderboard even if only reacting
        if (this.currentUser) {
            this.users.set(this.currentUser.username, this.currentUser);
        }

        const now = new Date();
        const cycleStart = startOfWeek(now, { weekStartsOn: 1 });
        const cycleEnd = endOfWeek(now, { weekStartsOn: 1 });
        const currentUsername = this.currentUser ? this.currentUser.username : null;

        this.comments.forEach(comment => {
            // Safety check for invalid comments or data structures
            if (!comment || !comment.author || !comment.author.username) return;

            const date = new Date(comment.created_at);
            if (isNaN(date.getTime())) return; // Skip invalid dates

            // Store user info from comment author
            if (!this.users.has(comment.author.username)) {
                this.users.set(comment.author.username, comment.author);
            }

            // Only score if in current cycle
            if (isWithinInterval(date, { start: cycleStart, end: cycleEnd })) {
                const authorName = comment.author.username;
                this.ensureScoreEntry(authorName);
                const score = this.scores.get(authorName);

                // Base Comment Score
                score.points += this.SCORE_COMMENT;
                score.commentCount++;

                // Process Reactions
                if (comment.reactions && Array.isArray(comment.reactions)) {
                    comment.reactions.forEach(r => {
                        let count = Number(r.count);
                        if (isNaN(count)) count = 0; // Prevent NaN

                        const isMe = r.me === true;
                        
                        // 1. Calculate Received Points (for Author)
                        // Don't count emojis you put on your own comment
                        let effectiveCount = count;
                        if (authorName === currentUsername && isMe) {
                            effectiveCount = Math.max(0, count - 1);
                        }

                        if (effectiveCount > 0) {
                            const points = effectiveCount * this.SCORE_REACTION_RECEIVED;
                            score.points += points;
                            score.reactionPoints += points;
                        }

                        // 2. Calculate Given Points (for Reactor)
                        // "If you leave an emoji on someones comment you also get credit karma"
                        // Note: We can only track this for the current user via 'me' flag
                        if (isMe && currentUsername) {
                            // Don't award for reacting to self
                            if (authorName !== currentUsername) {
                                this.ensureScoreEntry(currentUsername);
                                const myScore = this.scores.get(currentUsername);
                                myScore.points += this.SCORE_REACTION_GIVEN;
                            }
                        }
                    });
                }

                // Mentions
                const mentions = this.extractMentions(comment.raw_content || "");
                mentions.forEach(mentionedUsername => {
                    if (!mentionedUsername) return;
                    if (mentionedUsername === authorName) return; // No points for self-mentioning

                    // Author gets points for giving mention
                    score.points += this.SCORE_MENTION_GIVEN;

                    // Receiver gets points
                    this.ensureScoreEntry(mentionedUsername);
                    const receiverScore = this.scores.get(mentionedUsername);
                    receiverScore.points += this.SCORE_MENTION_RECEIVED;
                    receiverScore.mentionPoints += this.SCORE_MENTION_RECEIVED;
                });
            }
        });
    }

    ensureScoreEntry(username) {
        if (!this.scores.has(username)) {
            this.scores.set(username, {
                username: username,
                points: 0,
                commentCount: 0,
                reactionPoints: 0,
                mentionPoints: 0
            });
        }
    }

    renderLeaderboard() {
        const sortedScores = Array.from(this.scores.values())
            .sort((a, b) => b.points - a.points);

        if (sortedScores.length === 0) {
            this.leaderboardList.innerHTML = '<li class="empty-state">No existence detected this cycle. Be the first.</li>';
            return;
        }

        this.leaderboardList.innerHTML = sortedScores.map((s, index) => {
            const user = this.users.get(s.username);
            const avatarUrl = user ? user.avatar_url : 'https://images.websim.ai/avatar/default.webp';
            const isMe = this.currentUser && s.username === this.currentUser.username;

            // Rank Color Classes
            const rankClass = index < 3 ? `rank-${index + 1}` : '';

            return `
                <li class="${isMe ? 'highlight' : ''}">
                    <span class="rank ${rankClass}">#${index + 1}</span>
                    <img src="${avatarUrl}" class="avatar-sm" alt="${s.username}">
                    <div class="info">
                        <div class="name-row">
                            <span class="name">${s.username}${isMe ? '<span class="is-me">YOU</span>' : ''}</span>
                            <span class="score">${s.points}</span>
                        </div>
                        <div class="stats-row">
                            <span class="stat" title="Comments"> ${s.commentCount}</span>
                            <span class="stat" title="Reaction Karma"> ${s.reactionPoints}</span>
                            <span class="stat" title="Mention Karma"> ${s.mentionPoints}</span>
                        </div>
                    </div>
                </li>
            `;
        }).join('');
    }

    addActivityItem(comment) {
        const li = document.createElement('li');
        li.className = 'activity-item';

        let content = comment.raw_content || "";
        if (content.length > 60) content = content.substring(0, 60) + '...';

        // Simple time string
        const time = new Date(comment.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        li.innerHTML = `
            <div class="activity-header">
                <img src="${comment.author.avatar_url}" class="activity-avatar">
                <span class="activity-user">${comment.author.username}</span>
                <span class="activity-time">${time}</span>
            </div>
            <div class="activity-content">${content}</div>
        `;

        this.activityFeed.insertBefore(li, this.activityFeed.firstChild);
        if (this.activityFeed.children.length > 20) {
            this.activityFeed.lastChild.remove();
        }
    }

    // --- Entity Visualizer ---

    renderEntities() {
        // Keep existing elements if possible to maintain position, or rebuild?
        // Let's rebuild for simplicity but try to match existing positions if we wanted to be fancy.
        // For now, clear all and redraw is safest for consistency.

        const existingKeys = new Set(this.entityElements.keys());

        // Get top 20 users
        const sortedScores = Array.from(this.scores.values())
            .sort((a, b) => b.points - a.points)
            .slice(0, 25);

        // Current active keys
        const activeKeys = new Set(sortedScores.map(s => s.username));

        // Remove old
        for (const key of existingKeys) {
            if (!activeKeys.has(key)) {
                const el = this.entityElements.get(key);
                el.remove();
                this.entityElements.delete(key);
            }
        }

        // Add/Update new
        sortedScores.forEach(score => {
            const user = this.users.get(score.username);
            if (!user) return; // Happens if mentioned but not commented? 

            if (!this.entityElements.has(score.username)) {
                this.createEntityElement(user);
            }
        });
    }

    createEntityElement(user) {
        const el = document.createElement('div');
        el.className = 'entity-bubble';
        if (this.currentUser && user.username === this.currentUser.username) el.classList.add('me');

        el.innerHTML = `
            <img src="${user.avatar_url}" alt="${user.username}">
            <div class="entity-label">@${user.username}</div>
        `;

        // Set initial random position
        this.randomizePosition(el);

        // Click to mention
        el.addEventListener('click', () => {
             this.copyToClipboard(`@${user.username} `);
        });

        this.visualizer.appendChild(el);
        this.entityElements.set(user.username, el);

        // Start floating loop
        this.startFloating(el);
    }

    updateEntity(user) {
        // Find element, maybe pulse
        const el = this.entityElements.get(user.username);
        if (el) {
            // Pulse animation
            const img = el.querySelector('img');
            img.style.borderColor = '#fff';
            setTimeout(() => {
                 img.style.borderColor = '#000';
            }, 500);
        } else {
            // User might be new to top list
            this.renderEntities();
        }
    }

    randomizePosition(el) {
        const x = Math.random() * 80 + 10; // 10% to 90%
        const y = Math.random() * 80 + 10;
        el.style.left = `${x}%`;
        el.style.top = `${y}%`;
    }

    startFloating(el) {
        // Move periodically
        const interval = 3000 + Math.random() * 4000;

        const move = () => {
            if (!el.isConnected) return;
            const x = Math.random() * 80 + 10; // keep within 10-90% to avoid edges
            const y = Math.random() * 80 + 10;
            // Use transform for smooth movement from CSS transition
            // But we used left/top.
            // Let's use translate on top of base position? 
            // Actually, simply changing left/top with CSS transition is easiest.
            el.style.left = `${x}%`;
            el.style.top = `${y}%`;

            setTimeout(move, interval);
        };

        setTimeout(move, 100);
    }

    startCycleTimer() {
        const update = () => {
            const now = new Date();
            const end = endOfWeek(now, { weekStartsOn: 1 });
            let diff = end - now;
            if (diff < 0) diff = 0;

            const d = Math.floor(diff / (1000 * 60 * 60 * 24));
            const h = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
            const m = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

            this.cycleCountdown.textContent = `${d}d ${h}h ${m}m`;
        };
        update();
        setInterval(update, 60000); // Update every minute is enough
    }

    copyToClipboard(text) {
        navigator.clipboard.writeText(text).then(() => {
            // Toast feedback
            const btn = document.getElementById('postBtn');
            const originalText = btn.innerHTML;
            btn.innerHTML = `COPIED ${text.trim()}!`;
            setTimeout(() => btn.innerHTML = originalText, 2000);
        }).catch(console.error);
    }

    playPing() {
        if (!this.audioEnabled) return;

        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();

        osc.connect(gain);
        gain.connect(this.audioCtx.destination);

        // Digital blip
        osc.type = 'square';
        osc.frequency.setValueAtTime(800, this.audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(100, this.audioCtx.currentTime + 0.15);

        gain.gain.setValueAtTime(0.05, this.audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + 0.15);

        osc.start();
        osc.stop(this.audioCtx.currentTime + 0.15);
    }
}