export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      location_pings: {
        Row: {
          id: string
          latitude: number
          longitude: number
          recorded_at: string
          shift_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          latitude: number
          longitude: number
          recorded_at?: string
          shift_id: string
          user_id: string
        }
        Update: {
          id?: string
          latitude?: number
          longitude?: number
          recorded_at?: string
          shift_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_pings_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      google_connection: {
        Row: {
          access_token: string
          connected_at: string
          connected_by: string | null
          email: string
          expires_at: string
          id: number
          refresh_token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_token: string
          connected_at?: string
          connected_by?: string | null
          email: string
          expires_at: string
          id?: number
          refresh_token: string
          updated_at?: string
        }
        Update: {
          access_token?: string
          connected_at?: string
          connected_by?: string | null
          email?: string
          expires_at?: string
          id?: number
          refresh_token?: string
          updated_at?: string
        }
        Relationships: []
      }
      jobber_connection: {
        Row: {
          access_token: string
          account_name: string | null
          connected_at: string
          connected_by: string | null
          expires_at: string
          id: number
          refresh_token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_token: string
          account_name?: string | null
          connected_at?: string
          connected_by?: string | null
          expires_at: string
          id?: number
          refresh_token: string
          updated_at?: string
        }
        Update: {
          access_token?: string
          account_name?: string | null
          connected_at?: string
          connected_by?: string | null
          expires_at?: string
          id?: number
          refresh_token?: string
          updated_at?: string
        }
        Relationships: []
      }
      jobber_oauth_states: {
        Row: {
          provider: string
          created_at: string
          state: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          provider?: string
          created_at?: string
          state: string
          user_id: string
        }
        Update: {
          provider?: string
          created_at?: string
          state?: string
          user_id?: string
        }
        Relationships: []
      }
      pin_events: {
        Row: {
          created_at: string
          id: string
          occurred_at: string
          pin_id: string
          pin_type: Database["public"]["Enums"]["pin_type"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          occurred_at?: string
          pin_id: string
          pin_type: Database["public"]["Enums"]["pin_type"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          occurred_at?: string
          pin_id?: string
          pin_type?: Database["public"]["Enums"]["pin_type"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pin_events_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "pins"
            referencedColumns: ["id"]
          },
        ]
      }
      pins: {
        Row: {
          archived_at: string | null
          address: string | null
          created_at: string
          id: string
          latitude: number
          lead_name: string | null
          longitude: number
          notes: string | null
          pin_type: Database["public"]["Enums"]["pin_type"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          address?: string | null
          created_at?: string
          id?: string
          latitude: number
          lead_name?: string | null
          longitude: number
          notes?: string | null
          pin_type: Database["public"]["Enums"]["pin_type"]
          updated_at?: string
          user_id: string
        }
        Update: {
          archived_at?: string | null
          address?: string | null
          created_at?: string
          id?: string
          latitude?: number
          lead_name?: string | null
          longitude?: number
          notes?: string | null
          pin_type?: Database["public"]["Enums"]["pin_type"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          jobber_user_id: string | null
          created_at: string
          email: string
          full_name: string | null
          id: string
          is_active: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          jobber_user_id?: string | null
          created_at?: string
          email: string
          full_name?: string | null
          id: string
          is_active?: boolean
          updated_at?: string
        }
        Update: {
          jobber_user_id?: string | null
          created_at?: string
          email?: string
          full_name?: string | null
          id?: string
          is_active?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      leads: {
        Row: { id: string; user_id: string; pin_id: string | null; first_name: string; last_name: string | null; phone: string | null; email: string | null; address: string | null; description: string; status: string; job_value: number | null; jobber_job_number: string | null; office_note: string | null; booked_at: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; user_id: string; pin_id?: string | null; first_name: string; last_name?: string | null; phone?: string | null; email?: string | null; address?: string | null; description: string; status?: string; job_value?: number | null; jobber_job_number?: string | null; office_note?: string | null; booked_at?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; user_id?: string; pin_id?: string | null; first_name?: string; last_name?: string | null; phone?: string | null; email?: string | null; address?: string | null; description?: string; status?: string; job_value?: number | null; jobber_job_number?: string | null; office_note?: string | null; booked_at?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      commission_settings: {
        Row: { id: number; one_time_spot: number; one_time_office: number; plan_spot: number; plan_office: number; lead_rate: number; updated_at: string }
        Insert: { id?: number; one_time_spot?: number; one_time_office?: number; plan_spot?: number; plan_office?: number; lead_rate?: number; updated_at?: string }
        Update: { id?: number; one_time_spot?: number; one_time_office?: number; plan_spot?: number; plan_office?: number; lead_rate?: number; updated_at?: string }
        Relationships: []
      }
      commission_adjustments: {
        Row: { id: string; user_id: string; amount: number; reason: string; quote_id: string | null; lead_id: string | null; occurred_at: string; created_by: string | null; created_at: string }
        Insert: { id?: string; user_id: string; amount: number; reason: string; quote_id?: string | null; lead_id?: string | null; occurred_at?: string; created_by?: string | null; created_at?: string }
        Update: { id?: string; user_id?: string; amount?: number; reason?: string; quote_id?: string | null; lead_id?: string | null; occurred_at?: string; created_by?: string | null; created_at?: string }
        Relationships: []
      }
      rep_invoice_profiles: {
        Row: { user_id: string; legal_name: string; address: string | null; gst_number: string | null; updated_at: string }
        Insert: { user_id: string; legal_name: string; address?: string | null; gst_number?: string | null; updated_at?: string }
        Update: { user_id?: string; legal_name?: string; address?: string | null; gst_number?: string | null; updated_at?: string }
        Relationships: []
      }
      commission_invoices: {
        Row: { id: string; user_id: string; invoice_number: string; period_start: string; period_end: string; lines: Json; subtotal: number; gst: number; total: number; sent_to: string; sent_at: string; paid_at: string | null }
        Insert: { id?: string; user_id: string; invoice_number: string; period_start: string; period_end: string; lines: Json; subtotal: number; gst?: number; total: number; sent_to: string; sent_at?: string; paid_at?: string | null }
        Update: { id?: string; user_id?: string; invoice_number?: string; period_start?: string; period_end?: string; lines?: Json; subtotal?: number; gst?: number; total?: number; sent_to?: string; sent_at?: string; paid_at?: string | null }
        Relationships: []
      }
      activity_events: {
        Row: { id: string; occurred_at: string; kind: string; user_id: string | null; quote_id: string | null; lead_id: string | null; customer: string | null; city: string | null; amount: number | null; plan: string | null; pin_id: string | null }
        Insert: { pin_id?: string | null; id?: string; occurred_at?: string; kind: string; user_id?: string | null; quote_id?: string | null; lead_id?: string | null; customer?: string | null; city?: string | null; amount?: number | null; plan?: string | null }
        Update: { pin_id?: string | null; id?: string; occurred_at?: string; kind?: string; user_id?: string | null; quote_id?: string | null; lead_id?: string | null; customer?: string | null; city?: string | null; amount?: number | null; plan?: string | null }
        Relationships: []
      }
      rep_commission_rates: {
        Row: { user_id: string; one_time_spot: number | null; one_time_office: number | null; plan_spot: number | null; plan_office: number | null; lead_rate: number | null; updated_at: string }
        Insert: { user_id: string; one_time_spot?: number | null; one_time_office?: number | null; plan_spot?: number | null; plan_office?: number | null; lead_rate?: number | null; updated_at?: string }
        Update: { user_id?: string; one_time_spot?: number | null; one_time_office?: number | null; plan_spot?: number | null; plan_office?: number | null; lead_rate?: number | null; updated_at?: string }
        Relationships: []
      }
      app_secrets: {
        Row: { name: string; value: string }
        Insert: { name: string; value: string }
        Update: { name?: string; value?: string }
        Relationships: []
      }
      invoice_reminders: {
        Row: { user_id: string; period_start: string; kind: string; sent_at: string }
        Insert: { user_id: string; period_start: string; kind: string; sent_at?: string }
        Update: { user_id?: string; period_start?: string; kind?: string; sent_at?: string }
        Relationships: []
      }
      jobber_properties: {
        Row: { jobber_property_id: string; jobber_client_id: string | null; client_name: string | null; street: string | null; city: string | null; postal_code: string | null; address: string | null; latitude: number | null; longitude: number | null; geocode_failed: boolean; synced_at: string }
        Insert: { jobber_property_id: string; jobber_client_id?: string | null; client_name?: string | null; street?: string | null; city?: string | null; postal_code?: string | null; address?: string | null; latitude?: number | null; longitude?: number | null; geocode_failed?: boolean; synced_at?: string }
        Update: { jobber_property_id?: string; jobber_client_id?: string | null; client_name?: string | null; street?: string | null; city?: string | null; postal_code?: string | null; address?: string | null; latitude?: number | null; longitude?: number | null; geocode_failed?: boolean; synced_at?: string }
        Relationships: []
      }
      jobber_jobs: {
        Row: { jobber_job_id: string; jobber_property_id: string | null; job_number: number | null; title: string | null; status: string | null; created_at: string | null; start_at: string | null; completed_at: string | null; synced_at: string; job_type: string | null; visits_completed: number; last_completed_at: string | null; future_visits: number; unscheduled_visits: number }
        Insert: { jobber_job_id: string; jobber_property_id?: string | null; job_number?: number | null; title?: string | null; status?: string | null; created_at?: string | null; start_at?: string | null; completed_at?: string | null; synced_at?: string; job_type?: string | null; visits_completed?: number; last_completed_at?: string | null; future_visits?: number; unscheduled_visits?: number }
        Update: { jobber_job_id?: string; jobber_property_id?: string | null; job_number?: number | null; title?: string | null; status?: string | null; created_at?: string | null; start_at?: string | null; completed_at?: string | null; synced_at?: string; job_type?: string | null; visits_completed?: number; last_completed_at?: string | null; future_visits?: number; unscheduled_visits?: number }
        Relationships: []
      }
      jobber_import_state: {
        Row: { id: number; properties_done_at: string | null; jobs_done_at: string | null; properties_count: number | null; jobs_count: number | null }
        Insert: { id?: number; properties_done_at?: string | null; jobs_done_at?: string | null; properties_count?: number | null; jobs_count?: number | null }
        Update: { id?: number; properties_done_at?: string | null; jobs_done_at?: string | null; properties_count?: number | null; jobs_count?: number | null }
        Relationships: []
      }
      time_off: {
        Row: { id: string; jobber_user_id: string | null; person_name: string; start_date: string; end_date: string; note: string | null; created_by: string | null; created_at: string }
        Insert: { id?: string; jobber_user_id?: string | null; person_name: string; start_date: string; end_date: string; note?: string | null; created_by?: string | null; created_at?: string }
        Update: { id?: string; jobber_user_id?: string | null; person_name?: string; start_date?: string; end_date?: string; note?: string | null; created_by?: string | null; created_at?: string }
        Relationships: []
      }
      jobber_webhooks: {
        Row: { id: string; topic: string; url: string; created_at: string }
        Insert: { id: string; topic: string; url: string; created_at?: string }
        Update: { id?: string; topic?: string; url?: string; created_at?: string }
        Relationships: []
      }
      route_cities: {
        Row: { id: string; name: string; sort: number; created_at: string }
        Insert: { id?: string; name: string; sort?: number; created_at?: string }
        Update: { id?: string; name?: string; sort?: number; created_at?: string }
        Relationships: []
      }
      routes: {
        Row: { id: string; city_id: string; number: number; nickname: string | null; polygon: Json; color: string; notes: string | null; door_estimate: number | null; door_estimate_at: string | null; created_by: string | null; created_at: string; updated_at: string }
        Insert: { id?: string; city_id: string; number: number; nickname?: string | null; polygon: Json; color?: string; notes?: string | null; door_estimate?: number | null; door_estimate_at?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Update: { id?: string; city_id?: string; number?: number; nickname?: string | null; polygon?: Json; color?: string; notes?: string | null; door_estimate?: number | null; door_estimate_at?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
        Relationships: []
      }
      route_assignments: {
        Row: { id: string; route_id: string; user_id: string; starts_on: string; ends_on: string; created_by: string | null; created_at: string }
        Insert: { id?: string; route_id: string; user_id: string; starts_on: string; ends_on: string; created_by?: string | null; created_at?: string }
        Update: { id?: string; route_id?: string; user_id?: string; starts_on?: string; ends_on?: string; created_by?: string | null; created_at?: string }
        Relationships: []
      }
      crews: {
        Row: {
          id: string
          name: string
          members: Json
          work_days: number[]
          day_start: string
          day_end: string
          active: boolean
          sort: number
          created_at: string
        }
        Insert: {
          id?: string
          name: string
          members?: Json
          work_days?: number[]
          day_start?: string
          day_end?: string
          active?: boolean
          sort?: number
          created_at?: string
        }
        Update: {
          id?: string
          name?: string
          members?: Json
          work_days?: number[]
          day_start?: string
          day_end?: string
          active?: boolean
          sort?: number
          created_at?: string
        }
        Relationships: []
      }
      schedule_visits: {
        Row: {
          id: string
          start_at: string
          end_at: string | null
          all_day: boolean
          user_ids: string[]
          city: string | null
          lat: number | null
          lng: number | null
          value: number
          synced_at: string
        }
        Insert: {
          id: string
          start_at: string
          end_at?: string | null
          all_day?: boolean
          user_ids?: string[]
          city?: string | null
          lat?: number | null
          lng?: number | null
          value?: number
          synced_at?: string
        }
        Update: {
          id?: string
          start_at?: string
          end_at?: string | null
          all_day?: boolean
          user_ids?: string[]
          city?: string | null
          lat?: number | null
          lng?: number | null
          value?: number
          synced_at?: string
        }
        Relationships: []
      }
      schedule_sync: {
        Row: { id: number; synced_at: string | null; range_start: string | null; range_end: string | null }
        Insert: { id?: number; synced_at?: string | null; range_start?: string | null; range_end?: string | null }
        Update: { id?: number; synced_at?: string | null; range_start?: string | null; range_end?: string | null }
        Relationships: []
      }
      quotes: {
        Row: {
          cancelled_at: string | null
          cancel_reason: string | null
          sent_at: string | null
          approved_at: string | null
          viewed_at: string | null
          lost_at: string | null
          jobber_subtotal: number | null
          jobber_plan_subtotal: number | null
          commission_type: string | null
          commission_override: number | null
          commission_note: string | null
          sms_sent_at: string | null
          email_sent_at: string | null
          send_error: string | null
          jobber_quote_url: string | null
          jobber_plan_quote_id: string | null
          jobber_plan_quote_url: string | null
          plan_status: string | null
          slot_start: string | null
          slot_end: string | null
          slot_crew_id: string | null
          booked_at: string | null
          booking_note: string | null
          jobber_plan_job_id: string | null
          address: string | null
          annual_subtotal: number
          closed_at: string | null
          closed_at_door: boolean | null
          created_at: string
          email: string | null
          first_name: string
          first_visit_items: Json
          first_visit_subtotal: number
          id: string
          inputs: Json
          jobber_client_id: string | null
          jobber_job_id: string | null
          jobber_property_id: string | null
          jobber_quote_id: string | null
          last_name: string | null
          notes: string | null
          phone: string | null
          pin_id: string | null
          plan: string
          recurring_visit_items: Json | null
          recurring_visit_subtotal: number | null
          scheduled_date: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancelled_at?: string | null
          cancel_reason?: string | null
          sent_at?: string | null
          approved_at?: string | null
          viewed_at?: string | null
          lost_at?: string | null
          jobber_subtotal?: number | null
          jobber_plan_subtotal?: number | null
          commission_type?: string | null
          commission_override?: number | null
          commission_note?: string | null
          sms_sent_at?: string | null
          email_sent_at?: string | null
          send_error?: string | null
          jobber_quote_url?: string | null
          jobber_plan_quote_id?: string | null
          jobber_plan_quote_url?: string | null
          plan_status?: string | null
          slot_start?: string | null
          slot_end?: string | null
          slot_crew_id?: string | null
          booked_at?: string | null
          booking_note?: string | null
          jobber_plan_job_id?: string | null
          address?: string | null
          annual_subtotal: number
          closed_at?: string | null
          closed_at_door?: boolean | null
          created_at?: string
          email?: string | null
          first_name: string
          first_visit_items: Json
          first_visit_subtotal: number
          id?: string
          inputs: Json
          jobber_client_id?: string | null
          jobber_job_id?: string | null
          jobber_property_id?: string | null
          jobber_quote_id?: string | null
          last_name?: string | null
          notes?: string | null
          phone?: string | null
          pin_id?: string | null
          plan: string
          recurring_visit_items?: Json | null
          recurring_visit_subtotal?: number | null
          scheduled_date?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cancelled_at?: string | null
          cancel_reason?: string | null
          sent_at?: string | null
          approved_at?: string | null
          viewed_at?: string | null
          lost_at?: string | null
          jobber_subtotal?: number | null
          jobber_plan_subtotal?: number | null
          commission_type?: string | null
          commission_override?: number | null
          commission_note?: string | null
          sms_sent_at?: string | null
          email_sent_at?: string | null
          send_error?: string | null
          jobber_quote_url?: string | null
          jobber_plan_quote_id?: string | null
          jobber_plan_quote_url?: string | null
          plan_status?: string | null
          slot_start?: string | null
          slot_end?: string | null
          slot_crew_id?: string | null
          booked_at?: string | null
          booking_note?: string | null
          jobber_plan_job_id?: string | null
          address?: string | null
          annual_subtotal?: number
          closed_at?: string | null
          closed_at_door?: boolean | null
          created_at?: string
          email?: string | null
          first_name?: string
          first_visit_items?: Json
          first_visit_subtotal?: number
          id?: string
          inputs?: Json
          jobber_client_id?: string | null
          jobber_job_id?: string | null
          jobber_property_id?: string | null
          jobber_quote_id?: string | null
          last_name?: string | null
          notes?: string | null
          phone?: string | null
          pin_id?: string | null
          plan?: string
          recurring_visit_items?: Json | null
          recurring_visit_subtotal?: number | null
          scheduled_date?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quotes_pin_id_fkey"
            columns: ["pin_id"]
            isOneToOne: false
            referencedRelation: "pins"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          clock_in_lat: number | null
          clock_in_lng: number | null
          clock_in_time: string
          clock_out_lat: number | null
          clock_out_lng: number | null
          clock_out_time: string | null
          created_at: string
          id: string
          total_minutes: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          clock_in_lat?: number | null
          clock_in_lng?: number | null
          clock_in_time?: string
          clock_out_lat?: number | null
          clock_out_lng?: number | null
          clock_out_time?: string | null
          created_at?: string
          id?: string
          total_minutes?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          clock_in_lat?: number | null
          clock_in_lng?: number | null
          clock_in_time?: string
          clock_out_lat?: number | null
          clock_out_lng?: number | null
          clock_out_time?: string | null
          created_at?: string
          id?: string
          total_minutes?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      zone_assignees: {
        Row: {
          created_at: string
          id: string
          user_id: string
          zone_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          user_id: string
          zone_id: string
        }
        Update: {
          created_at?: string
          id?: string
          user_id?: string
          zone_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "zone_assignees_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "zones"
            referencedColumns: ["id"]
          },
        ]
      }
      zones: {
        Row: {
          activity: string
          color: string
          created_at: string
          created_by: string
          ends_on: string
          id: string
          name: string
          note: string | null
          polygon: NonNullable<Json>
          starts_on: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activity?: string
          color?: string
          created_at?: string
          created_by: string
          ends_on: string
          id?: string
          name: string
          note?: string | null
          polygon: NonNullable<Json>
          starts_on: string
          updated_at?: string
        }
        Update: {
          activity?: string
          color?: string
          created_at?: string
          created_by?: string
          ends_on?: string
          id?: string
          name?: string
          note?: string | null
          polygon?: NonNullable<Json>
          starts_on?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      jobber_property_summary: {
        Row: { jobber_property_id: string; jobber_client_id: string | null; client_name: string | null; street: string | null; city: string | null; postal_code: string | null; address: string | null; latitude: number | null; longitude: number | null; geocode_failed: boolean; synced_at: string; jobs_done: number; jobs_open: number; last_done_at: string | null; is_plan_member: boolean | null; plan_title: string | null }
        Relationships: []
      }
    }
    Functions: {
      reorder_routes: { Args: { _city: string; _ids: string[] }; Returns: undefined }
      google_status: {
        Args: never
        Returns: {
          connected: boolean
          connected_at: string
          email: string
        }[]
      }
      jobber_status: {
        Args: never
        Returns: {
          account_name: string | null
          connected: boolean
          connected_at: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "rep" | "setter" | "closer" | "flyer"
      pin_type: "flyer" | "not_home" | "comeback" | "quote" | "not_interested" | "sale"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "rep", "setter", "closer", "flyer"],
      pin_type: ["flyer", "not_home", "comeback", "quote", "not_interested", "sale"],
    },
  },
} as const
