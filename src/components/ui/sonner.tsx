import { Toaster as Sonner, type ToasterProps } from "sonner";
import {
  CircleCheck,
  CircleAlert,
  TriangleAlert,
  Info,
  LoaderCircle,
} from "lucide-react";
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
      richColors
      closeButton
      position="top-right"
      duration={3000}
      icons={{
        success: <CircleCheck size={17} />,
        info: <Info size={17} />,
        warning: <TriangleAlert size={17} />,
        error: <CircleAlert size={17} />,
        loading: <LoaderCircle size={17} className="animate-spin" />,
      }}
      {...props}
    />
  );
}
