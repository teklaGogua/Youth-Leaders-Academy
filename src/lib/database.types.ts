export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type AppRole = 'participant' | 'administrator';
export type CompetitionStatus = 'draft' | 'published' | 'archived';
export type ApplicationStatus = 'registered' | 'pending' | 'approved' | 'rejected' | 'cancelled';

type TimestampFields = {
  created_at: string;
  updated_at: string;
};

export type ParticipantRegistration = TimestampFields & {
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  age: number | null;
  biography: string | null;
  school: string | null;
  grade: string | null;
  teacher_name: string | null;
  guardian_full_name: string | null;
  guardian_phone: string | null;
  guardian_email: string | null;
  guardian_verified_at: string | null;
  guardian_verified_email: string | null;
  step_1_completed_at: string | null;
  step_2_completed_at: string | null;
  step_3_completed_at: string | null;
  step_4_completed_at: string | null;
  terms_version: string | null;
  terms_accepted_at: string | null;
  privacy_version: string | null;
  privacy_accepted_at: string | null;
  parental_consent_at: string | null;
  parental_consent_rejected_at: string | null;
  parental_consent_terms_version: string | null;
  parental_consent_privacy_version: string | null;
  parental_consent_version: string | null;
  guardian_consent_pending_at: string | null;
  completed_at: string | null;
};

export type LegalDocument = {
  id: string;
  document_type: 'terms' | 'privacy' | 'guardian_consent';
  version: string;
  title: string;
  content: string;
  is_current: boolean;
  approved_at: string | null;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          role: AppRole;
          full_name: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: { full_name?: string | null };
        Relationships: [];
      };
      participants: {
        Row: TimestampFields & {
          id: string;
          user_id: string;
          first_name: string | null;
          last_name: string | null;
          age: number | null;
          biography: string | null;
          school: string | null;
          grade: string | null;
          teacher_name: string | null;
          parent_contact_name: string | null;
          parent_contact_phone: string | null;
          parent_contact_email: string | null;
        };
        Insert: {
          user_id: string;
          first_name?: string | null;
          last_name?: string | null;
          age?: number | null;
          biography?: string | null;
          school?: string | null;
          grade?: string | null;
          teacher_name?: string | null;
          parent_contact_name?: string | null;
          parent_contact_phone?: string | null;
          parent_contact_email?: string | null;
        };
        Update: Partial<
          Omit<Database['public']['Tables']['participants']['Insert'], 'user_id' | 'id'>
        >;
        Relationships: [];
      };
      participant_registrations: {
        Row: ParticipantRegistration;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      legal_documents: {
        Row: LegalDocument;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      competitions: {
        Row: TimestampFields & {
          id: string;
          slug: string;
          title: string;
          description: string | null;
          registration_start: string | null;
          registration_end: string | null;
          event_date: string | null;
          fee: number | null;
          status: CompetitionStatus;
          stage_1_threshold: number | null;
        };
        Insert: {
          id?: string;
          slug: string;
          title: string;
          description?: string | null;
          registration_start?: string | null;
          registration_end?: string | null;
          event_date?: string | null;
          fee?: number | null;
          status?: CompetitionStatus;
          stage_1_threshold?: number | null;
        };
        Update: Partial<Database['public']['Tables']['competitions']['Insert']>;
        Relationships: [];
      };
      applications: {
        Row: TimestampFields & {
          id: string;
          participant_id: string;
          competition_id: string;
          status: ApplicationStatus;
          cancelled_at: string | null;
          last_registered_at: string | null;
        };
        Insert: {
          id?: string;
          participant_id: string;
          competition_id: string;
          status?: ApplicationStatus;
          cancelled_at?: string | null;
          last_registered_at?: string | null;
        };
        Update: {
          status?: ApplicationStatus;
          updated_at?: string;
          cancelled_at?: string | null;
          last_registered_at?: string | null;
        };
        Relationships: [];
      };
      exam_results: {
        Row: TimestampFields & {
          id: string;
          application_id: string;
          stage: number;
          score: number | null;
          is_published: boolean;
          published_at: string | null;
          published_by: string | null;
          passed_to_next_stage: boolean | null;
          graded_by: string | null;
          graded_at: string | null;
        };
        Insert: {
          id?: string;
          application_id: string;
          stage?: number;
          score?: number | null;
          is_published?: boolean;
          published_at?: string | null;
          published_by?: string | null;
          passed_to_next_stage?: boolean | null;
          graded_by?: string | null;
          graded_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['exam_results']['Insert']>;
        Relationships: [];
      };
      faq_entries: {
        Row: TimestampFields & {
          id: string;
          question: string;
          answer: string;
          category: string | null;
          is_published: boolean;
        };
        Insert: {
          id?: string;
          question: string;
          answer: string;
          category?: string | null;
          is_published?: boolean;
        };
        Update: Partial<Database['public']['Tables']['faq_entries']['Insert']>;
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: string;
          actor_id: string | null;
          reason: string | null;
          action: string;
          entity_table: string;
          entity_id: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      admin_dashboard_summary: { Args: Record<PropertyKey, never>; Returns: Json };
      admin_search_participants: {
        Args: { p_query?: string; p_limit?: number; p_offset?: number };
        Returns: Json;
      };
      admin_get_participant_details: { Args: { p_user_id: string }; Returns: Json };
      admin_list_applications: {
        Args: {
          p_query?: string;
          p_status?: ApplicationStatus;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: Json;
      };
      admin_manage_competition: {
        Args: {
          p_action: string;
          p_id?: string;
          p_slug?: string;
          p_title?: string;
          p_description?: string;
          p_start?: string;
          p_end?: string;
          p_event_date?: string;
          p_fee?: number;
        };
        Returns: Json;
      };
      admin_cancel_application: { Args: { p_id: string; p_reason: string }; Returns: Json };
      admin_set_exam_score: {
        Args: { p_application_id: string; p_score: number | null; p_stage?: number };
        Returns: Json;
      };
      admin_bulk_set_exam_scores: {
        Args: { p_entries: Json; p_stage?: number };
        Returns: Json;
      };
      admin_set_stage_threshold: {
        Args: { p_competition_id: string; p_threshold: number | null };
        Returns: Json;
      };
      admin_publish_exam_results: {
        Args: { p_competition_id: string; p_stage?: number; p_publish?: boolean };
        Returns: Json;
      };
      admin_set_account_status: {
        Args: { p_id: string; p_status: string; p_reason: string };
        Returns: Json;
      };
      is_administrator: { Args: Record<PropertyKey, never>; Returns: boolean };
      save_participant_registration_step: {
        Args: { p_step: number; p_payload: Json };
        Returns: Json;
      };
      complete_participant_registration: { Args: Record<PropertyKey, never>; Returns: boolean };
      update_participant_profile: { Args: { p_section: string; p_payload: Json }; Returns: Json };
      validate_guardian_decision_token: { Args: { p_token_hash: string }; Returns: boolean };
      confirm_guardian_decision: {
        Args: {
          p_token_hash: string;
          p_agree: boolean;
          p_terms_version: string | null;
          p_privacy_version: string | null;
          p_guardian_consent_version: string | null;
        };
        Returns: string;
      };
      register_for_competition: {
        Args: { p_competition_id: string };
        Returns: Json;
      };
      cancel_competition_registration: {
        Args: { p_application_id: string };
        Returns: Json;
      };
    };
    Enums: {
      app_role: AppRole;
      competition_status: CompetitionStatus;
      application_status: ApplicationStatus;
    };
    CompositeTypes: Record<string, never>;
  };
};
