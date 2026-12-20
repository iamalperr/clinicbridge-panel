import SpecialtyAssistantPage, { specialtyMetadata } from "@/components/landing/SpecialtyAssistantPage";
import { DENTAL_CLINIC_PAGE } from "@/lib/seo/specialtyPages";

export const metadata = specialtyMetadata(DENTAL_CLINIC_PAGE);

export default function DentalClinicAssistantPage() {
  return <SpecialtyAssistantPage page={DENTAL_CLINIC_PAGE} />;
}
