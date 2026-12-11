export interface Subject {
  id: string;
  code: string;
  name: string;
}

export interface ClassItem {
  id: string;
  name: string;
  gradeLevel: number;
  schoolYear: number;
}

export interface ClassDetail extends ClassItem {
  students: { enrollmentId: string; id: string; studentNumber: string; fullName: string }[];
  assignments: {
    id: string;
    teacherId: string;
    teacherName: string;
    subjectId: string;
    subjectName: string;
  }[];
}

export interface StudentLite {
  id: string;
  userId: string | null;
  studentNumber: string;
  fullName: string;
}

export interface TeacherLite {
  id: string;
  userId: string | null;
  fullName: string;
  phone: string | null;
}

export const gradeLabel = (n: number) => `${n}.ª classe`;