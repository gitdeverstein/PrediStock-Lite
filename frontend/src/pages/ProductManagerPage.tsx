import { useTranslation } from "react-i18next";
import "@/operations.css";
import { OperationsHeading } from "@/components/operations/OperationsUI";
import ProductManagerEntree from "../components/ProductManagerEntree";
import ProductManagerSortie from "../components/ProductManagerSortie";

const ProductManagerPage = () => {
  const { t } = useTranslation();
  return (
    <div className="ops-page space-y-6">
      <OperationsHeading title={t("stockManager.title")} description={t("stockManager.description")} />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <ProductManagerEntree />
        <ProductManagerSortie />
      </div>
    </div>
  );
};

export default ProductManagerPage;
