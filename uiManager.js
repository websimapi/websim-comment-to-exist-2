import { endOfWeek } from 'https://esm.sh/date-fns@2.30.0';

export class UIManager {
    constructor() {
        this.leaderboardList = document.getElementById('leaderboardList');
        this.activityFeed = document.getElementById('activityFeed');
        this.cycleCountdown = document.getElementById('cycleCountdown');
        this.postBtn = document.getElementById('postBtn');
        
        this.setupTabs();
    }

    setupTabs() {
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

    updateUserStatus(user) {
        const el = document.getElementById('currentUserStatus');
        if (user) {
            el.innerHTML = `<span class="status-dot online"></span> ${user.username}`;
        } else {
            el.innerHTML = `<span class="status-dot"></span> Observer`;
        }
    }

    renderLeaderboard(scores, users, currentUser) {
        const sortedScores = Array.from(scores.values())
            .sort((a, b) => b.points - a.points);

        if (sortedScores.length === 0) {
            this.leaderboardList.innerHTML = '<li class="empty-state">No existence detected this cycle. Be the first.</li>';
            return;
        }

        this.leaderboardList.innerHTML = sortedScores.map((s, index) => {
            const user = users.get(s.username);
            const avatarUrl = user ? user.avatar_url : 'https://images.websim.ai/avatar/default.webp';
            const isMe = currentUser && s.username === currentUser.username;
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
        setInterval(update, 60000);
    }

    flashCopyFeedback(text) {
        navigator.clipboard.writeText(text).then(() => {
            const originalText = this.postBtn.innerHTML;
            this.postBtn.innerHTML = `COPIED ${text.trim()}!`;
            setTimeout(() => this.postBtn.innerHTML = originalText, 2000);
        }).catch(console.error);
    }
}

