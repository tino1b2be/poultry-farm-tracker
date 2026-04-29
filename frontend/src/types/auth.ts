export interface AuthUser {
  userId: string;
  email: string;
  name?: string | null;
}

export interface UserFarm {
  farmId: string;
  name: string;
  role: 'owner' | 'operator' | 'viewer';
}

export interface AuthState {
  user: AuthUser | null;
  farm: UserFarm | null;
  loading: boolean;
}
