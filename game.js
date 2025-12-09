import { ScoreManager } from './scoreManager.js';
import { Visualizer } from './visualizer.js';
import { UIManager } from './uiManager.js';
import { AudioManager } from './audioManager.js';
import { startOfWeek } from 'https://esm.sh/date-fns@2.30.0';

export class Game {
    constructor() {
        this.currentUser = null;
        this.project = null;
        this.comments = [];

        // Modules
        this.audio = new AudioManager();
        this.scoreManager = new ScoreManager();
        this.ui = new UIManager();
        this.visualizer = new Visualizer('visualizer', (username) => {
            this.ui.flashCopyFeedback(`@${username} `);
        });
        
        // removed this.users = new Map(); 
        // removed this.scores = new Map(); 
        // removed this.entityElements = new Map(); 

        // removed DOM Elements references
        // removed Constants

        // Interaction
        window.addEventListener('click', () => {
            this.audio.resume();
        }, { once: true });
    }

    async init() {
        // 1. Get Context
        this.currentUser = await window.websim.getCurrentUser();
        this.project = await window.websim.getCurrentProject();

        this.ui.updateUserStatus(this.currentUser);
        this.setupEventListeners();
        this.ui.startCycleTimer();

        // 2. Load Data
        await this.fetchAllComments();

        // 3. Process & Render
        this.refreshState();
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

        this.ui.addActivityItem(comment);
        this.audio.playPing();

        this.refreshState();

        // Also check if mentions need entity updates
        const mentions = this.scoreManager.extractMentions(comment.raw_content || "");
        mentions.forEach(username => {
            this.visualizer.highlightEntity(username);
        });
        this.visualizer.highlightEntity(comment.author.username);
    }

    refreshState() {
        const { scores, users } = this.scoreManager.process(this.comments, this.currentUser);
        this.ui.renderLeaderboard(scores, users, this.currentUser);
        this.visualizer.update(users, scores, this.currentUser);
    }
}