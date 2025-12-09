import { startOfWeek, endOfWeek, isWithinInterval } from 'https://esm.sh/date-fns@2.30.0';

export class ScoreManager {
    constructor() {
        this.scores = new Map();
        this.users = new Map();
        
        this.CONSTANTS = {
            SCORE_COMMENT: 10,
            SCORE_MENTION_GIVEN: 5,
            SCORE_MENTION_RECEIVED: 20,
            SCORE_REACTION_RECEIVED: 10,
            SCORE_REACTION_GIVEN: 5
        };
    }

    extractMentions(text) {
        if (!text) return [];
        const regex = /@(\\w+)/g;
        const matches = [...text.matchAll(regex)];
        return [...new Set(matches.map(m => m[1]))];
    }

    process(comments, currentUser) {
        this.users.clear();
        this.scores.clear();

        // Ensure current user is tracked
        if (currentUser) {
            this.users.set(currentUser.username, currentUser);
        }

        const now = new Date();
        const cycleStart = startOfWeek(now, { weekStartsOn: 1 });
        const cycleEnd = endOfWeek(now, { weekStartsOn: 1 });
        const currentUsername = currentUser ? currentUser.username : null;

        comments.forEach(comment => {
            if (!comment || !comment.author || !comment.author.username) return;

            const date = new Date(comment.created_at);
            if (isNaN(date.getTime())) return;

            if (!this.users.has(comment.author.username)) {
                this.users.set(comment.author.username, comment.author);
            }

            if (isWithinInterval(date, { start: cycleStart, end: cycleEnd })) {
                this.calculateCommentScore(comment, currentUsername);
            }
        });

        return { scores: this.scores, users: this.users };
    }

    calculateCommentScore(comment, currentUsername) {
        const authorName = comment.author.username;
        this.ensureScoreEntry(authorName);
        const score = this.scores.get(authorName);

        // Base Score
        score.points += this.CONSTANTS.SCORE_COMMENT;
        score.commentCount++;

        // Reactions
        if (comment.reactions && Array.isArray(comment.reactions)) {
            comment.reactions.forEach(r => {
                let count = Number(r.count) || 0;
                const isMe = r.me === true;

                // Received Points
                let effectiveCount = count;
                if (authorName === currentUsername && isMe) {
                    effectiveCount = Math.max(0, count - 1);
                }

                if (effectiveCount > 0) {
                    const points = effectiveCount * this.CONSTANTS.SCORE_REACTION_RECEIVED;
                    score.points += points;
                    score.reactionPoints += points;
                }

                // Given Points (only trackable for current user)
                if (isMe && currentUsername && authorName !== currentUsername) {
                    this.ensureScoreEntry(currentUsername);
                    const myScore = this.scores.get(currentUsername);
                    myScore.points += this.CONSTANTS.SCORE_REACTION_GIVEN;
                }
            });
        }

        // Mentions
        const mentions = this.extractMentions(comment.raw_content || "");
        mentions.forEach(mentionedUsername => {
            if (!mentionedUsername || mentionedUsername === authorName) return;

            score.points += this.CONSTANTS.SCORE_MENTION_GIVEN;

            this.ensureScoreEntry(mentionedUsername);
            const receiverScore = this.scores.get(mentionedUsername);
            receiverScore.points += this.CONSTANTS.SCORE_MENTION_RECEIVED;
            receiverScore.mentionPoints += this.CONSTANTS.SCORE_MENTION_RECEIVED;
        });
    }

    ensureScoreEntry(username) {
        if (!this.scores.has(username)) {
            this.scores.set(username, {
                username,
                points: 0,
                commentCount: 0,
                reactionPoints: 0,
                mentionPoints: 0
            });
        }
    }
}