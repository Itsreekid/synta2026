/**
 * OFFERS CONFIGURATION
 * Use this file to manage the features displayed for each offer.
 */

window.OFFERS_FEATURES_CONFIG = {
    // Default features used if an offer has no features in the database
    "default": [
        { text: " (Live 🟢) حصص تفاعلية مباشرة في الاعلامية ", active: true },
        { text: "تمارين مرفقة بإصلاح PDFs", active: true },
        { text: "امتحانات تقييمية في جميع الاعلامية", active: true },
        { text: "منتدى - Forum للتفاعل مع الأساتذة", active: true }
    ],

    // Specific features and images for each offer
    "offers": {
        "ac44c4af-3bc6-4d38-a3aa-a6c7b3b1eeea": {
            "image": "/source/offres/slogan2.webp",
            "features": [
                { text: " (Live 🟢) حصص تفاعلية مباشرة في الاعلامية ", active: true },
                { text: "تمارين مرفقة بإصلاح PDFs", active: true },
                { text: "🎁 2025 تسجيلات عرض ملخر و علخر في الانفو ", active: true },
                { text: "حصص نصائح حول الصحة النفسية", active: true }
            ]
        },
        "Offre Pro": {
            "features": [
                { text: "حصص تفاعلية مباشرة (Live 🟢) في جميع المواد", active: true },
                { text: "تسجيلات الحصص المباشرة (REC 🔴) لجميع المواد", active: true },
                { text: "تمارين مرفقة بإصلاح PDFs", active: true },
                { text: "امتحانات تقييمية في جميع المواد", active: true },
                { text: "منتدى - Forum للتفاعل مع الأساتذة", active: false }
            ]
        },
        // You can also use the Offer ID (UUID) as a key:
        "550e8400-e29b-41d4-a716-446655440000": [
            { text: "Exemple de fonctionnalité par ID", active: true },
            { text: "Fonctionnalité désactivée", active: false }
        ]
    },

    // Keep the entitlement key independent of the student-facing label.
    withBugi(features) {
        return [
            ...features.filter(item => item.active),
            { key: 'bugi', text: 'مساعدك الذكي Bugi', active: true },
            ...features.filter(item => !item.active)
        ];
    },

    /**
     * Function to get features for an offer
     */
    getFeatures: function (offer) {
        let list = [];

        // 1. Prioritize Database data (from the Admin Panel edits)
        if (offer.features && (Array.isArray(offer.features) ? offer.features.length > 0 : Object.keys(offer.features).length > 0)) {
            const data = offer.features;
            if (Array.isArray(data)) {
                list = data.map(text => typeof text === 'string' ? { text, active: true } : text);
            } else {
                list = Object.entries(data).map(([text, active]) => ({ text, active: !!active }));
            }
            if (list.some(item => item.key === 'bugi' && item.active === true)) {
                // Older offers may also contain the same manually entered benefit.
                return this.withBugi(list.filter(item => item.key !== 'bugi' &&
                    !/^(?:Tutorat Bugi|مساعدك الذكي Bugi)$/iu.test(String(item.text).trim())));
            }
            return list;
        }

        // 2. Fallback to hardcoded specific features
        let entry = this.offers[offer.id] || this.offers[offer.title];
        if (entry) {
            list = Array.isArray(entry) ? entry : (entry.features || []);
            return list.map(item => typeof item === 'string' ? { text: item, active: true } : item);
        }

        // 3. Default fallback
        return this.default.map(item => typeof item === 'string' ? { text: item, active: true } : item);
    },

    /**
     * Function to get a custom image for an offer if defined
     */
    getImage: function (offer) {
        if (offer.image_url) {
            return offer.image_url;
        }
        let entry = this.offers[offer.id] || this.offers[offer.title];
        if (entry && entry.image) {
            return entry.image;
        }
        return null;
    }
};
