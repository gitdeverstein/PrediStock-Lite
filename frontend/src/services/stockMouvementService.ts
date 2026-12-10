import { apiFetch } from "@/lib/api-client";
import { API_BASE_URL } from "@/lib/api-client";
import i18next from "i18next";

export interface StockMouvementData {
    id_movement?: number;
    produit: number;
    quantity: number;
    movement_type: 'IN' | 'OUT' | 'ADJUSTMENT' | 'RETURN' | 'SCRAP';
    reason: string;
    notes?: string;
    unit_price?: number;
    product_name?: string;
}

export const stockMouvementService = {
    createStockMouvement: async (data: StockMouvementData) => {
        const response = await apiFetch(`${API_BASE_URL}/stock/mouvements/`, { // ✅ corrigé
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`,
            },
            body: JSON.stringify(data),
        });

        if (!response.ok) {
            const text = await response.text();
            try {
                const errorData = JSON.parse(text);
                throw new Error(errorData.message || i18next.t('errors.movementCreate'));
            } catch {
                throw new Error(`Erreur serveur (${response.status})`);
            }
        }

        return await response.json();
    },

    updateStockMouvement: async (id: number, data: Partial<StockMouvementData>) => {
        const response = await apiFetch(`${API_BASE_URL}/stock/mouvements/${id}/`, { // ✅ corrigé
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`,
            },
            body: JSON.stringify(data),
        });

        if (!response.ok) {
            const text = await response.text();
            try {
                const errorData = JSON.parse(text);
                throw new Error(errorData.message || i18next.t('errors.movementUpdate'));
            } catch {
                throw new Error(`Erreur serveur (${response.status})`);
            }
        }

        return await response.json();
    },

    getStockMouvements: async (params?: { search?: string; movement_type?: string }) => {
        let url = `${API_BASE_URL}/stock/mouvements/`; // ✅ corrigé

        if (params) {
            const queryParams = new URLSearchParams();
            if (params.search) queryParams.append('search', params.search);
            if (params.movement_type) queryParams.append('movement_type', params.movement_type);
            if (queryParams.toString()) url += `?${queryParams.toString()}`;
        }

        const response = await apiFetch(url, {
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('token')}`,
                'Content-Type': 'application/json',
            },
        });

        if (!response.ok) {
            const text = await response.text();
            try {
                const errorData = JSON.parse(text);
                throw new Error(errorData.message || i18next.t('errors.movementList'));
            } catch {
                throw new Error(`Erreur serveur (${response.status})`);
            }
        }

        return await response.json();
    },

    getStockMouvementById: async (id: number) => {
        const response = await apiFetch(`${API_BASE_URL}/stock/mouvements/${id}/`, { // ✅ corrigé
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('token')}`,
                'Content-Type': 'application/json',
            },
        });

        if (!response.ok) {
            const text = await response.text();
            try {
                const errorData = JSON.parse(text);
                throw new Error(errorData.message || i18next.t('errors.movementGet'));
            } catch {
                throw new Error(`Erreur serveur (${response.status})`);
            }
        }

        return await response.json();
    }
};