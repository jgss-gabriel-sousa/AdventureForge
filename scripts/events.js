export function setupEvents(onNavigate) {
    document.body.addEventListener("click", event => {
        const button = event.target.closest("button[data-next-screen]");
        if (!button) return;

        const nextScreenId = button.dataset.nextScreen;
        if (nextScreenId) {
            onNavigate(nextScreenId);
        }
    });
}
