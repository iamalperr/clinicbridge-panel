import SpecialtyAssistantPage, { specialtyMetadata } from "@/components/landing/SpecialtyAssistantPage";
import { HAIR_TRANSPLANT_CLINIC_PAGE } from "@/lib/seo/specialtyPages";

export const metadata = specialtyMetadata(HAIR_TRANSPLANT_CLINIC_PAGE);

export default function HairTransplantClinicAssistantPage() {
  return <SpecialtyAssistantPage page={HAIR_TRANSPLANT_CLINIC_PAGE} />;
}
