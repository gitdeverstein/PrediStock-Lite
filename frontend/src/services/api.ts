import { API_BASE_URL } from "@/lib/api-client";
import { apiFetch } from "@/lib/api-client";
import { CreateUserData, UserResponse, CreateProductData, ProductResponse, CreateSupplierData, SupplierResponse, Category, CategoryCreateData, ApiResponse, User, Role } from "@/types/types";

import { ToastService } from "./toast.service";
import i18next from "i18next";
import { LoginData } from "@/types/login";
import { interpretAdminPortalResponse, type AdminPortalResult } from "@/lib/admin-portal";

// Read at call time: a build chunk cycle can evaluate this module before API_BASE_URL is set.
export const catalogueUrl = (endpoint = "") => `${API_BASE_URL}/catalogue${endpoint}`;

// notifySuccess: false for reads and availability checks, where the backend's success message is noise.
// notifyError: false when the caller shows its own translated error (the error is still thrown).
export const handleHttpErrors = async (
  response: Response,
  { notifySuccess = true, notifyError = true }: { notifySuccess?: boolean; notifyError?: boolean } = {},
) => {
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      i18next.t('errors.nonJson', { status: response.status, text: text.slice(0, 500) }),
    );
  }

  if (!response.ok) {
    let errorMessage = data.message || data.detail || i18next.t('errors.generic');
    // Details are the envelope's data/errors; on a bare body, every key except the message ones.
    const errorDetails = data.data ?? data.errors ?? data;
    const META_KEYS = ["success", "message", "detail", "data", "errors"];

    if (errorDetails && typeof errorDetails === "object" && !Array.isArray(errorDetails)) {
      const details = Object.entries(errorDetails)
        .filter(([key, value]) => value != null && !(errorDetails === data && META_KEYS.includes(key)))
        .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`)
        .join("\n");
      if (details) errorMessage = `${errorMessage}\n${details}`;
    } else if (Array.isArray(errorDetails)) {
      errorMessage = `${errorMessage}\n${errorDetails.join("\n")}`;
    }

    if (notifyError) {
      switch (response.status) {
        case 400:
          ToastService.error(errorMessage);
          break;
        case 401:
          ToastService.error(i18next.t('errors.unauthorized', { message: errorMessage }));
          break;
        case 403:
          ToastService.error(i18next.t('errors.forbidden', { message: errorMessage }));
          break;
        case 404:
          ToastService.error(i18next.t('errors.notFound', { message: errorMessage }));
          break;
        default:
          ToastService.error(errorMessage);
      }
    }
    throw new Error(errorMessage);
  }

  if (data.success === true && data.data !== undefined) {
    if (notifySuccess && data.message) {
      ToastService.success(data.message);
    }
    return data.data;
  }

  if (notifySuccess && data.message) {
    ToastService.success(data.message);
  }
  return data;
};

export const UserService = {
  getUsers: async (): Promise<UserResponse[]> => {
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/accounts/users/`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("token")}`,
          },
        },
      );
      const data = await handleHttpErrors(response, { notifySuccess: false });
      return data.results || data; 
    } catch (error) {
      console.error("Récupération des utilisateurs échouée:", error);
      throw error;
    }
  },

  updateUser: async (
    userId: string,
    userData: CreateUserData,
  ): Promise<UserResponse> => {
    try {
      const response = await apiFetch(`${API_BASE_URL}/accounts/users/${userId}/`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({
          ...userData,
          id: userId,
        }),
      });
      return handleHttpErrors(response);
    } catch (error) {
      console.error("Mise à jour de l'utilisateur échouée:", error);
      throw error;
    }
  },

  updateProfile: async (
    userData: Omit<Partial<User>, 'avatar'> & { avatar?: File | string | null },
  ): Promise<User> => {
    try {
      const formData = new FormData();
      const editableFields = new Set([
        'first_name', 'last_name', 'email', 'phone', 'department', 'location', 'biography', 'avatar',
      ]);
      Object.entries(userData).forEach(([key, value]) => {
        if (editableFields.has(key) && value !== undefined && value !== null) {
          if (value instanceof File) {
            formData.append(key, value);
          } else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
            formData.append(key, String(value));
          }
        }
      });

      const response = await apiFetch(`${API_BASE_URL}/accounts/profile/`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: formData,
      });
      return handleHttpErrors(response);
    } catch (error) {
      console.error("Mise à jour du profil échouée:", error);
      throw error;
    }
  },
  Login: async (userData: LoginData): Promise<UserResponse> => {
    try {
      const response = await apiFetch(`${API_BASE_URL}/accounts/login/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(userData),
      });
      return handleHttpErrors(response);
    } catch (error) {
      console.error("Connexion échouée:", error);
      throw error;
    }
  },
  verifyItem: async (parameter: string, value: string): Promise<boolean> => {
    try {
      const data = {
        [parameter]: value,
      };
      const response = await apiFetch(
        `${API_BASE_URL}/accounts/check-availability/`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(data),
        },
      );
      await handleHttpErrors(response, { notifySuccess: false });
      return true;
    } catch (error) {
      console.error("Vérification de l'utilisateur échouée:", error);
      return false;
    }
  },
  verifyItems: async (nom: string, prenom: string): Promise<boolean> => {
    try {
      const data = {
        last_name: nom,
        first_name: prenom,
      };
      const response = await apiFetch(
        `${API_BASE_URL}/accounts/check-availability/`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${localStorage.getItem("token")}`,
          },
          body: JSON.stringify(data),
        },
      );
      await handleHttpErrors(response, { notifySuccess: false });
      return true;
    } catch (error) {
      console.error("Vérification de l'utilisateur échouée:", error);
      return false;
    }
  },
  // notify: false where the page shows its own success banner and inline error (Comptes).
  createUser: async (
    userData: CreateUserData,
    notify: { notifySuccess?: boolean; notifyError?: boolean } = {},
  ): Promise<UserResponse> => {
    try {
      const response = await apiFetch(`${API_BASE_URL}/accounts/register/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(userData),
      });
      return handleHttpErrors(response, notify);
    } catch (error) {
      console.error("Création de l'utilisateur échouée:", error);
      throw error;
    }
  },
  /** Portail administrateur : `enabled` si le backend l'expose, `disabled` s'il répond 404. */
  adminPortalStatus: async (): Promise<"enabled" | "disabled"> => {
    const response = await apiFetch(`${API_BASE_URL}/accounts/admin-portal/login/`);
    if (response.ok) return "enabled";
    if (response.status === 404) return "disabled";
    throw new Error(`Portail administrateur indisponible (${response.status}).`);
  },
  adminPortalLogin: (credentials: LoginData): Promise<AdminPortalResult<{ user: User }>> =>
    postAdminPortal("login", credentials),
  adminPortalRegister: (payload: AdminPortalRegisterPayload): Promise<AdminPortalResult<{ email: string }>> =>
    postAdminPortal("register", payload),
};

export interface AdminPortalRegisterPayload {
  setup_key: string;
  first_name: string;
  last_name: string;
  email: string;
  password: string;
  password_confirm: string;
}

/**
 * Appel du portail sans toast ni journalisation du corps : les erreurs sont rendues
 * dans la page, et la clé d'installation ou le mot de passe ne doivent jamais apparaître en console.
 */
async function postAdminPortal<T>(action: "login" | "register", body: LoginData | AdminPortalRegisterPayload): Promise<AdminPortalResult<T>> {
  try {
    const response = await apiFetch(`${API_BASE_URL}/accounts/admin-portal/${action}/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload: unknown = await response.json().catch(() => null);
    return interpretAdminPortalResponse<T>(response.status, payload);
  } catch {
    return { ok: false, reason: "unavailable", fieldErrors: {} };
  }
}

export const ProductService = {
  createProduct: async (
    productData: CreateProductData | FormData,
  ): Promise<ProductResponse> => {
    try {
      let formData: FormData;
      if (productData instanceof FormData) {
        formData = productData;
      } else {
        formData = new FormData();
        Object.entries(productData).forEach(([key, value]) => {
          if (value !== undefined) {
            if (value instanceof File) {
              formData.append(key, value);
            } else {
              formData.append(key, String(value));
            }
          }
        });
      }

      const response = await apiFetch(`${API_BASE_URL}/catalogue/products/`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: formData,
      });
      return handleHttpErrors(response);
    } catch (error) {
      console.error("Création du produit échouée:", error);
      throw error;
    }
  },
};

export const SupplierService = {
  createSupplier: async (
    supplierData: CreateSupplierData,
  ): Promise<SupplierResponse> => {
    try {
      // Transformer les données pour correspondre au format du backend
      const transformedData = {
        name: supplierData.name,
        email: supplierData.email,
        phone: supplierData.phone,
        address: supplierData.address,
        lead_time: supplierData.leadTime,
        min_order_quantity: supplierData.minOrderQuantity,
        max_order_quantity: supplierData.maxOrderQuantity,
        is_active: supplierData.isActive,
        products: supplierData.products || '',   // ← ajouter
        };

      const response = await apiFetch(`${API_BASE_URL}/catalogue/suppliers/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Requested-With": "XMLHttpRequest",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify(transformedData),
      });
      return handleHttpErrors(response, { notifySuccess: false, notifyError: false });
    } catch (error) {
      console.error("Création du fournisseur échouée:", error);
      throw error;
    }
  },

  updateSupplier: async (
    supplierId: string,
    supplierData: CreateSupplierData,
  ): Promise<SupplierResponse> => {
    try {
      const transformedData = {
        name: supplierData.name,
        email: supplierData.email,
        phone: supplierData.phone,
        address: supplierData.address,
        lead_time: supplierData.leadTime,
        min_order_quantity: supplierData.minOrderQuantity,
        max_order_quantity: supplierData.maxOrderQuantity,
        is_active: supplierData.isActive,
        products: supplierData.products || '',   // ← ajouter
        };

      const response = await apiFetch(
        `${API_BASE_URL}/catalogue/suppliers/${supplierId}/`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: `Bearer ${localStorage.getItem("token")}`,
          },
          body: JSON.stringify(transformedData),
        },
      );
      return handleHttpErrors(response, { notifySuccess: false, notifyError: false });
    } catch (error) {
      console.error("Mise à jour du fournisseur échouée:", error);
      throw error;
    }
  },

  getAllSuppliers: async (): Promise<SupplierResponse> => {
    try {
      const response = await apiFetch(`${API_BASE_URL}/catalogue/suppliers/`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`, // ← ajouter cette ligne
        },
      });
      return handleHttpErrors(response, { notifySuccess: false });
    } catch (error) {
      console.error("Récupération des fournisseurs échouée:", error);
      throw error;
    }
  },
};

  //Api Role
export interface RoleData {
    name?: string;
    description?: string;
    permissions?: string[];
    [key: string]: unknown;
}

export const RoleService = {
    createRole: async (roleData: RoleData): Promise<unknown> => {
        try {
            const response = await apiFetch(`${API_BASE_URL}/accounts/roles/`, {
                method: "POST",
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                },
                body: JSON.stringify(roleData),
            });
            return handleHttpErrors(response);
        } catch (error) {
            console.error("Création du rôle échouée:", error);
            throw error;
        }
    },
    updateRole: async (roleId: string, roleData: RoleData): Promise<unknown> => {
        // console.log("Updating role with ID:", roleId, "and data:", roleData);
        try {
            const response = await apiFetch(`${API_BASE_URL}/accounts/roles/${roleId}/`, {
                method: "PATCH",
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                },
                body: JSON.stringify(roleData),
            });
            return handleHttpErrors(response);
        } catch (error) {
            console.error("Mise à jour du rôle échouée:", error);
            throw error;
        }
    },
    getAllRoles: async (): Promise<Role[]> => {
        try {
            const response = await apiFetch(`${API_BASE_URL}/accounts/roles/`, {
                method: "GET",
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                }
            });
            const data = await handleHttpErrors(response, { notifySuccess: false });
            return data.results || data;
        } catch (error) {
            console.error("Récupération des rôles échouée:", error);
            throw error;
        }
    },
    getRoles: async (): Promise<Role[]> => {
        try {
            const response = await apiFetch(`${API_BASE_URL}/accounts/roles/`, {
                method: "GET",
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                },
            });
            const data = await handleHttpErrors(response, { notifySuccess: false });
            return data.results || data;
        } catch (error) {
            console.error("Récupération des rôles échouée:", error);
            throw error;
        }
    },
}

//Category API Service
class CategoryAPI {
  private async makeRequest<T>(
    endpoint: string,
    options: RequestInit = {},
  ): Promise<ApiResponse<T>> {
    try {
      const token = localStorage.getItem("token");
      const response = await apiFetch(catalogueUrl(endpoint), {
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...options.headers,
        },
        ...options,
      });

      const text = await response.text();
      //   console.log('Response text:', text);

      try {
        const result = JSON.parse(text); // Essayer de parser le JSON

        if (!response.ok) {
          throw new Error(
            result.message || `HTTP error! status: ${response.status}`,
          );
        }

        return result;
      } catch (parseError) {
        console.error("JSON Parse Error:", parseError);
        throw parseError;
      }
    } catch (error) {
      console.error(`Erreur API ${endpoint}:`, error);
      throw error;
    }
  }

  async getCategories(): Promise<ApiResponse<Category[]>> {
    return this.makeRequest<Category[]>("/categories/"); // /category/ → /categories/
  }

  async createCategory(
    categoryData: CategoryCreateData,
  ): Promise<ApiResponse<Category>> {
    return this.makeRequest<Category>("/categories/", {
      // /category/ → /categories/
      method: "POST",
      body: JSON.stringify(categoryData),
    });
  }

  async updateCategory(
    id: string,
    categoryData: CategoryCreateData,
  ): Promise<ApiResponse<Category>> {
    return this.makeRequest<Category>(`/categories/${id}/`, {
      // /category/ → /categories/
      method: "PUT",
      body: JSON.stringify(categoryData),
    });
  }

  async deleteCategory(id: string): Promise<ApiResponse<void>> {
    return this.makeRequest<void>(`/categories/${id}/`, {
      // /category/ → /categories/
      method: "DELETE",
    });
  }
}

export const getAccessToken = () => {
  return (
    localStorage.getItem("accessToken") || `${localStorage.getItem("token")}`
  );
};

export const categoryAPI = new CategoryAPI();
