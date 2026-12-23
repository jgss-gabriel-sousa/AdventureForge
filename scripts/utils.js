export async function readFromFile(filename) {
    try {
        const response = await fetch(filename);
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} ao carregar "${filename}"`);
        }
        return await response.json();
    } catch (error) {
        console.error(`Erro ao carregar arquivo "${filename}":`, error);
        if (error instanceof SyntaxError) {
            throw new Error(`JSON inválido em "${filename}": ${error.message}`);
        }
        throw new Error(`Falha ao carregar "${filename}": ${error.message || error}`);
    }
}

export function normalizeImageConfig(rawImage, fallbackAlt = "") {
    if (!rawImage) return null;

    if (typeof rawImage === "string") {
        const src = rawImage.trim();
        if (!src) return null;
        return {
            src,
            alt: fallbackAlt,
            caption: "",
            fit: "cover",
            position: "center",
        };
    }

    if (typeof rawImage === "object" && !Array.isArray(rawImage)) {
        const src = typeof rawImage.src === "string" ? rawImage.src.trim() : "";
        if (!src) return null;
        return {
            src,
            alt: typeof rawImage.alt === "string" && rawImage.alt.trim() !== ""
                ? rawImage.alt
                : fallbackAlt,
            caption: typeof rawImage.caption === "string" ? rawImage.caption : "",
            fit: rawImage.fit === "contain" ? "contain" : "cover",
            position: typeof rawImage.position === "string" && rawImage.position.trim() !== ""
                ? rawImage.position.trim()
                : "center",
        };
    }

    return null;
}

export function preloadImages(array) {
    if (!preloadImages.list) {
        preloadImages.list = [];
    }
    const list = preloadImages.list;
    const uniqueUrls = [...new Set(array.filter(url => typeof url === "string" && url.trim() !== ""))];

    for (const url of uniqueUrls) {
        const img = new Image();
        img.onload = function () {
            const index = list.indexOf(this);
            if (index !== -1) {
                list.splice(index, 1);
            }
        };
        img.onerror = function () {
            const index = list.indexOf(this);
            if (index !== -1) {
                list.splice(index, 1);
            }
        };
        list.push(img);
        img.src = url;
    }
}
