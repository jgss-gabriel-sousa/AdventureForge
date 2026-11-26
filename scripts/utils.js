export async function readFromFile(filename) {
    try {
        const response = await fetch(filename);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} ao carregar "${filename}"`);
        }
        return await response.json();
    } catch (error) {
        console.error("Erro ao carregar arquivo:", error);
        throw error;
    }
}

export function preloadImages(array) {
    if (!preloadImages.list) {
        preloadImages.list = [];
    }
    const list = preloadImages.list;
    for (let i = 0; i < array.length; i++) {
        const img = new Image();
        img.onload = function () {
            const index = list.indexOf(this);
            if (index !== -1) {
                list.splice(index, 1);
            }
        };
        list.push(img);
        img.src = array[i];
    }
}
