export class Visualizer {
    constructor(containerId, onEntityClick) {
        this.container = document.getElementById(containerId);
        this.entityElements = new Map();
        this.onEntityClick = onEntityClick;
    }

    update(users, scores, currentUser) {
        const existingKeys = new Set(this.entityElements.keys());

        // Top 25
        const sortedScores = Array.from(scores.values())
            .sort((a, b) => b.points - a.points)
            .slice(0, 25);

        const activeKeys = new Set(sortedScores.map(s => s.username));

        // Remove old
        for (const key of existingKeys) {
            if (!activeKeys.has(key)) {
                const el = this.entityElements.get(key);
                if (el) el.remove();
                this.entityElements.delete(key);
            }
        }

        // Add/Update
        sortedScores.forEach(score => {
            const user = users.get(score.username);
            if (!user) return;

            if (!this.entityElements.has(score.username)) {
                this.createEntityElement(user, currentUser);
            }
        });
    }

    createEntityElement(user, currentUser) {
        const el = document.createElement('div');
        el.className = 'entity-bubble';
        if (currentUser && user.username === currentUser.username) el.classList.add('me');

        el.innerHTML = `
            <img src="${user.avatar_url}" alt="${user.username}">
            <div class="entity-label">@${user.username}</div>
        `;

        this.randomizePosition(el);

        el.addEventListener('click', () => {
             if (this.onEntityClick) this.onEntityClick(user.username);
        });

        this.container.appendChild(el);
        this.entityElements.set(user.username, el);
        this.startFloating(el);
    }

    highlightEntity(username) {
        const el = this.entityElements.get(username);
        if (el) {
            const img = el.querySelector('img');
            img.style.borderColor = '#fff';
            setTimeout(() => img.style.borderColor = '#000', 500);
        }
    }

    randomizePosition(el) {
        const x = Math.random() * 80 + 10; 
        const y = Math.random() * 80 + 10;
        el.style.left = `${x}%`;
        el.style.top = `${y}%`;
    }

    startFloating(el) {
        const interval = 3000 + Math.random() * 4000;
        const move = () => {
            if (!el.isConnected) return;
            const x = Math.random() * 80 + 10;
            const y = Math.random() * 80 + 10;
            el.style.left = `${x}%`;
            el.style.top = `${y}%`;
            setTimeout(move, interval);
        };
        setTimeout(move, 100);
    }
}