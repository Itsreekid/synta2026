/**
 * Admin Dashboard Core Utilities
 */

const AdminDashboard = {
    // Supabase client will be accessed via window.auth.supabase

    /**
     * loadOverview: Fetch and return general stats
     */
    async loadOverview() {
        try {
            const response = await fetch('/api/admin/overview-stats');
            if (!response.ok) throw new Error('Failed to fetch overview stats');
            const data = await response.json();
            return data;
        } catch (error) {
            console.error('Error loading admin overview:', error);
            return { success: false, error: error.message };
        }
    },

    async loadOffers(onPrograms) {
        try {
            const response = await fetch('/api/admin/offers');
            if (!response.ok) throw new Error('Failed to fetch offers');
            const data = await response.json();
            if (typeof onPrograms === 'function') onPrograms(data.facultyPrograms || []);
            return data.data;
        } catch (error) {
            console.error('Error loading offers:', error);
            return [];
        }
    },

    async loadStudents(page = 1, pageSize = 10, searchTerm = '', classFilter = '', branchFilter = '', sourceFilter = '', activityFilter = '', verifiedFilter = '', offerFilter = '') {
        try {
            const params = new URLSearchParams({
                page,
                pageSize,
                searchTerm,
                classFilter,
                branchFilter
            });
            if (sourceFilter) params.set('sourceFilter', sourceFilter);
            if (activityFilter) params.set('activityFilter', activityFilter);
            if (verifiedFilter) params.set('verifiedFilter', verifiedFilter);
            if (offerFilter) params.set('offerFilter', offerFilter);
            const response = await fetch(`/api/admin/students?${params.toString()}`, { cache: "no-store" });
            if (!response.ok) throw new Error('Failed to fetch students');
            const result = await response.json();
            return { data: result.data, count: result.count, callNotes: result.callNotes === true };
        } catch (error) {
            console.error('Error loading students:', error);
            return { data: [], count: 0, failed: true };
        }
    },

    async manageOffer(data) {
        try {
            const response = await fetch('/api/admin/offers', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
            const result = await response.json().catch(() => null);
            if (!response.ok || !result) {
                return { success: false, error: result?.error || 'Impossible d’enregistrer l’offre pour le moment.' };
            }
            return result;
        } catch (error) {
            console.error('Error managing offer:', error);
            return { success: false, error: error.message };
        }
    },

    async changeStudentPassword(studentId, newPassword) {
        try {
            const response = await fetch('/api/admin/change-student-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ studentId, newPassword })
            });
            if (!response.ok) throw new Error('Failed to change password');
            const result = await response.json();
            return result;
        } catch (error) {
            console.error('Error changing student password:', error);
            return { success: false, error: error.message };
        }
    },

    async getStudentDetails(id) {
        try {
            const response = await fetch(`/api/admin/student/${id}`);
            if (!response.ok) throw new Error('Failed to fetch details');
            return await response.json();
        } catch (error) {
            console.error(error);
            return { success: false, error: error.message };
        }
    },

    async deleteStudent(id) {
        try {
            const response = await fetch(`/api/admin/student/${encodeURIComponent(id)}`, { method: 'DELETE' });
            const data = await response.json().catch(() => ({}));
            // The server refuses deletion when financial history exists and explains why in French.
            if (!response.ok) return { success: false, error: data.error || 'La suppression a échoué.', canDeactivate: Boolean(data.canDeactivate) };
            return data;
        } catch (error) {
            console.error(error);
            return { success: false, error: 'Connexion interrompue. Réessayez.' };
        }
    },

    async setStudentActive(id, active) {
        try {
            const response = await fetch(`/api/admin/student/${encodeURIComponent(id)}/status`, {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) return { success: false, error: data.error || 'Le statut du compte n’a pas pu être modifié.' };
            return data;
        } catch (error) {
            console.error(error);
            return { success: false, error: 'Connexion interrompue. Réessayez.' };
        }
    },

    async generateLoginToken(id) {
        try {
            const response = await fetch(`/api/admin/student/${id}/generate-token`, { method: 'POST' });
            const data = await response.json().catch(() => ({}));
            // The server explains why in French (for example a deactivated account).
            if (!response.ok) return { success: false, error: data.error || 'Le lien n’a pas pu être créé.' };
            return data;
        } catch (error) {
            console.error(error);
            return { success: false, error: 'Connexion interrompue. Réessayez.' };
        }
    },

    async getActiveOffers() {
        try {
            const response = await fetch(`/api/admin/active-offers`);
            if (!response.ok) throw new Error('Failed to fetch active offers');
            return await response.json();
        } catch (error) {
            console.error(error);
            return { success: false, error: error.message };
        }
    },

    async enrollStudentPartial(studentId, offerId, amountPaid, isExternal = false) {
        try {
            const response = await fetch(`/api/admin/student/${studentId}/enroll-partial`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ offerId, amountPaid, isExternal })
            });
            return await response.json();
        } catch (error) {
            console.error(error);
            return { success: false, error: error.message };
        }
    },

    async payStudentDebt(studentId, amount, isExternal = false) {
        try {
            const response = await fetch(`/api/admin/student/${studentId}/pay-debt`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ amount, isExternal })
            });
            return await response.json();
        } catch (error) {
            console.error(error);
            return { success: false, error: error.message };
        }
    }
};

// Export to window
window.AdminDashboard = AdminDashboard;
