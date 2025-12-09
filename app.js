import { Game } from './game.js';

document.addEventListener('DOMContentLoaded', async () => {
    const game = new Game();
    try {
        await game.init();
    } catch (error) {
        console.error("Game Initialization Failed:", error);
    }
});

