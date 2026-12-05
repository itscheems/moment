import { useTranslation } from "react-i18next";
import { toast, Toaster, type ExternalToast } from "sonner";
import { useMediaQuery } from "@mantine/hooks";
import forms from "./Forms.module.css";
import styles from "./ActionToast.module.css";

const ACTION_TOASTER = "action";

type ActionToastOptions = Pick<ExternalToast, "action" | "duration"> & {
  type?: "error";
};

export function notifyAction(title: string, options: ActionToastOptions = {}) {
  const { type, duration, action } = options;
  const config = { toasterId: ACTION_TOASTER, duration, action };
  if (type === "error") {
    return toast.error(title, { ...config, duration: duration ?? 6_000 });
  }
  return toast(title, config);
}

export function ActionToaster() {
  const { t } = useTranslation();

  const aboveBottomNavigation = useMediaQuery("(max-width: 719px)");
  return (
    <Toaster
      id={ACTION_TOASTER}
      position="bottom-right"
      duration={2_000}
      containerAriaLabel={t("操作反馈")}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: styles.toast,
          content: styles.content,
          icon: styles.icon,
          actionButton: forms.primaryButton,
        },
      }}
      offset={
        aboveBottomNavigation
          ? { bottom: "calc(4.5rem + env(safe-area-inset-bottom))" }
          : undefined
      }
      mobileOffset={{
        bottom: "calc(4.5rem + env(safe-area-inset-bottom))",
        left: 16,
        right: 16,
      }}
    />
  );
}
