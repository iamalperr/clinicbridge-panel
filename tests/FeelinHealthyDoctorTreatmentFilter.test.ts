import { describe, expect, it } from "vitest";
import {
  buildClinicDoctorMatch,
  collapseRepeatedDoctorTitles,
  doctorMatchesTreatment,
  formatDoctorCardIdentity,
  selectDoctorsForTreatment,
} from "../lib/agency/doctorTreatmentMatch";

const plasticSurgeon = {
  id: "d1",
  fullName: "Ayşe Plastik",
  title: "Op. Dr.",
  specialty: "Plastik, Rekonstrüktif ve Estetik Cerrahi",
  expertiseAreas: ["Rhinoplasty", "Burun Estetiği"],
};

const entSurgeon = {
  id: "d2",
  fullName: "Mehmet KBB",
  specialty: "Kulak Burun Boğaz",
};

const oncologist = {
  id: "d3",
  fullName: "Kemik İliği Direktörü",
  specialty: "Kemik İliği Nakli",
  treatmentCategories: ["bone_marrow", "oncology"],
};

const dentist = {
  id: "d4",
  fullName: "Dt. Dt. Ayşegül Demir",
  title: "Dt.",
  specialty: "Diş Hekimi",
  treatmentCategories: ["dental"],
};

describe("FeelinHealthy doctor treatment filter", () => {
  it("keeps rhinoplasty-related doctors and drops unrelated specialties", () => {
    expect(doctorMatchesTreatment(plasticSurgeon, "aesthetic_surgery", "rhinoplasty")).toBe(true);
    expect(doctorMatchesTreatment(entSurgeon, "aesthetic_surgery", "rhinoplasty")).toBe(true);
    expect(doctorMatchesTreatment(oncologist, "aesthetic_surgery", "rhinoplasty")).toBe(false);
    expect(doctorMatchesTreatment(dentist, "aesthetic_surgery", "rhinoplasty")).toBe(false);

    const selected = selectDoctorsForTreatment(
      [plasticSurgeon, entSurgeon, oncologist, dentist],
      "aesthetic_surgery",
      "rhinoplasty"
    );
    expect(selected.map((doctor) => doctor.id)).toEqual(["d1", "d2"]);
  });

  it("hides the doctor section when no doctor matches the treatment", () => {
    const match = buildClinicDoctorMatch({
      doctors: [oncologist, dentist],
      category: "aesthetic_surgery",
      subTreatment: "rhinoplasty",
    });
    expect(match.hasRelevantDoctors).toBe(false);
    expect(match.doctors).toEqual([]);
    expect(match.matchBasis).toBe("none");
  });

  it("collapses duplicated titles such as Dt. Dt.", () => {
    expect(collapseRepeatedDoctorTitles("Dt. Dt. Ayşegül Demir")).toBe("Dt. Ayşegül Demir");
    expect(formatDoctorCardIdentity(dentist)).toEqual({
      title: "",
      fullName: "Dt. Ayşegül Demir",
    });
  });
});
