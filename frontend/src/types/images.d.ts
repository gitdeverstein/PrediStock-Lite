// Déclarations de modules pour les imports d'assets côté TypeScript.
// (Vite résout ces fichiers au build ; ce fichier couvre le type-check `tsc`.)

declare module "*.png" {
  const value: string;
  export default value;
}

declare module "*.PNG" {
  const value: string;
  export default value;
}

declare module "*.jpg" {
  const value: string;
  export default value;
}

declare module "*.jpeg" {
  const value: string;
  export default value;
}

declare module "*.svg" {
  const value: string;
  export default value;
}

declare module "*.gif" {
  const value: string;
  export default value;
}

declare module "*.webp" {
  const value: string;
  export default value;
}
