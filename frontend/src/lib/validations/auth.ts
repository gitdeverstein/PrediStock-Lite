import { z } from "zod";
import { ADMIN_PASSWORD_MIN_LENGTH } from "../admin-portal";

export const LOGIN_PASSWORD_MIN_LENGTH = 6;

// Schema for login form validation. Messages are i18n keys (login.validation), translated on display.
export const loginSchema = z.object({
  email: z
    .string()
    .min(1, "login.validation.emailRequired")
    .email("login.validation.emailInvalid"),
  password: z
    .string()
    .min(1, "login.validation.passwordRequired")
    .min(LOGIN_PASSWORD_MIN_LENGTH, "login.validation.passwordTooShort"),
});

export type LoginFormData = z.infer<typeof loginSchema>;

// Schema for registration form validation. Messages are i18n keys (register.validation), translated on display.
export const registerSchema = z.object({
  firstName: z
    .string()
    .min(1, "register.validation.firstNameRequired")
    .max(50, "register.validation.firstNameTooLong"),
  lastName: z
    .string()
    .min(1, "register.validation.lastNameRequired")
    .max(50, "register.validation.lastNameTooLong"),
  email: z
    .string()
    .min(1, "register.validation.emailRequired")
    .email("register.validation.emailInvalid"),
  department: z.string().optional(),
  role: z.literal("Utilisateur"),
  password: z
    .string()
    .min(1, "register.validation.passwordRequired")
    .min(8, "register.validation.passwordTooShort")
    .regex(/[A-Z]/, "register.validation.passwordUppercase")
    .regex(/[a-z]/, "register.validation.passwordLowercase")
    .regex(/[0-9]/, "register.validation.passwordDigit"),
  confirmPassword: z.string().min(1, "register.validation.confirmRequired"),
}).refine((data) => data.password === data.confirmPassword, {
  message: "register.validation.passwordMismatch",
  path: ["confirmPassword"],
});

export type RegisterFormData = z.infer<typeof registerSchema>;

// ─── Portail administrateur caché (/4dm1n) ───────────────────
// Les messages sont des clés i18n (namespace adminPortal.validation), traduites à l'affichage.

export const adminPortalLoginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "adminPortal.validation.emailRequired")
    .email("adminPortal.validation.emailInvalid"),
  password: z.string().min(1, "adminPortal.validation.passwordRequired"),
});

export type AdminPortalLoginFormData = z.infer<typeof adminPortalLoginSchema>;

export const adminPortalRegisterSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, "adminPortal.validation.firstNameRequired")
    .max(150, "adminPortal.validation.nameTooLong"),
  lastName: z
    .string()
    .trim()
    .min(1, "adminPortal.validation.lastNameRequired")
    .max(150, "adminPortal.validation.nameTooLong"),
  email: z
    .string()
    .trim()
    .min(1, "adminPortal.validation.emailRequired")
    .email("adminPortal.validation.emailInvalid"),
  password: z
    .string()
    .min(1, "adminPortal.validation.passwordRequired")
    .min(ADMIN_PASSWORD_MIN_LENGTH, "adminPortal.validation.passwordTooShort"),
  confirmPassword: z.string().min(1, "adminPortal.validation.confirmRequired"),
  setupKey: z.string().min(1, "adminPortal.validation.setupKeyRequired"),
}).refine((data) => data.password === data.confirmPassword, {
  message: "adminPortal.validation.passwordMismatch",
  path: ["confirmPassword"],
});

export type AdminPortalRegisterFormData = z.infer<typeof adminPortalRegisterSchema>;
