import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { billingRepo, type BillingBackupPayload } from '../services/repositories';
import type {
  Customer,
  Invoice,
  Payment,
  RateCard,
  RouteItem,
  SellerSettings,
  Shipment,
  UserRole,
} from '../types/domain';

export function useBillingData() {
  const { authReady, appUser } = useAuth();
  const enabled = authReady && Boolean(appUser?.active);

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    queryFn: () => billingRepo.getSettings(),
    enabled,
  });

  const routesQuery = useQuery({
    queryKey: ['routes'],
    queryFn: () => billingRepo.listRoutes(),
    enabled,
  });

  const customersQuery = useQuery({
    queryKey: ['customers'],
    queryFn: () => billingRepo.listCustomers(),
    enabled,
  });

  const rateCardsQuery = useQuery({
    queryKey: ['rateCards'],
    queryFn: () => billingRepo.listRateCards(),
    enabled,
  });

  const shipmentsQuery = useQuery({
    queryKey: ['shipments'],
    queryFn: () => billingRepo.listShipments(),
    enabled,
  });

  const invoicesQuery = useQuery({
    queryKey: ['invoices'],
    queryFn: () => billingRepo.listInvoices(),
    enabled,
  });

  const paymentsQuery = useQuery({
    queryKey: ['payments'],
    queryFn: () => billingRepo.listPayments(),
    enabled,
  });

  const isLoading =
    settingsQuery.isLoading ||
    routesQuery.isLoading ||
    customersQuery.isLoading ||
    rateCardsQuery.isLoading ||
    shipmentsQuery.isLoading ||
    invoicesQuery.isLoading ||
    paymentsQuery.isLoading;

  const error =
    settingsQuery.error ||
    routesQuery.error ||
    customersQuery.error ||
    rateCardsQuery.error ||
    shipmentsQuery.error ||
    invoicesQuery.error ||
    paymentsQuery.error;

  return {
    settings: settingsQuery.data,
    routes: routesQuery.data ?? [],
    customers: customersQuery.data ?? [],
    rateCards: rateCardsQuery.data ?? [],
    shipments: shipmentsQuery.data ?? [],
    invoices: invoicesQuery.data ?? [],
    payments: paymentsQuery.data ?? [],
    isLoading,
    error,
  };
}

export function useAuditLogs() {
  const { authReady, appUser } = useAuth();
  return useQuery({
    queryKey: ['auditLogs'],
    queryFn: () => billingRepo.listAuditLogs(),
    enabled: authReady && Boolean(appUser?.active),
  });
}

export function useUsersList() {
  const { authReady, isAdmin } = useAuth();
  return useQuery({
    queryKey: ['users'],
    queryFn: () => billingRepo.listUsers(),
    enabled: authReady && isAdmin,
  });
}

export function useBillingMutations() {
  const queryClient = useQueryClient();
  const { appUser } = useAuth();

  const requireActor = () => {
    if (!appUser) throw new Error('Not signed in');
    return appUser;
  };

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['settings'] });
    queryClient.invalidateQueries({ queryKey: ['routes'] });
    queryClient.invalidateQueries({ queryKey: ['customers'] });
    queryClient.invalidateQueries({ queryKey: ['rateCards'] });
    queryClient.invalidateQueries({ queryKey: ['shipments'] });
    queryClient.invalidateQueries({ queryKey: ['invoices'] });
    queryClient.invalidateQueries({ queryKey: ['payments'] });
    queryClient.invalidateQueries({ queryKey: ['auditLogs'] });
  };

  return {
    saveSettings: useMutation({
      mutationFn: (s: SellerSettings) => billingRepo.saveSettings(s, requireActor()),
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['settings'] });
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] });
      },
    }),
    saveRoute: useMutation({
      mutationFn: (r: RouteItem) => billingRepo.saveRoute(r, requireActor()),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ['routes'] }),
    }),
    deleteRoute: useMutation({
      mutationFn: (id: string) => billingRepo.deleteRoute(id, requireActor()),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ['routes'] }),
    }),
    saveCustomer: useMutation({
      mutationFn: (c: Customer) => billingRepo.saveCustomer(c, requireActor()),
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['customers'] });
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] });
      },
    }),
    deleteCustomer: useMutation({
      mutationFn: (id: string) => billingRepo.deleteCustomer(id, requireActor()),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ['customers'] }),
    }),
    saveRateCard: useMutation({
      mutationFn: (rc: RateCard) => billingRepo.saveRateCard(rc, requireActor()),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ['rateCards'] }),
    }),
    deleteRateCard: useMutation({
      mutationFn: (id: string) => billingRepo.deleteRateCard(id, requireActor()),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ['rateCards'] }),
    }),
    saveShipment: useMutation({
      mutationFn: (s: Shipment) => billingRepo.saveShipment(s, requireActor()),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shipments'] }),
    }),
    saveShipmentsBatch: useMutation({
      mutationFn: (list: Shipment[]) => billingRepo.saveShipmentsBatch(list, requireActor()),
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['shipments'] });
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] });
      },
    }),
    deleteShipments: useMutation({
      mutationFn: (ids: string[]) => billingRepo.deleteShipments(ids, requireActor()),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ['shipments'] }),
    }),
    saveDraftInvoice: useMutation({
      mutationFn: (inv: Invoice) => billingRepo.saveDraftInvoice(inv, requireActor()),
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['invoices'] });
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] });
      },
    }),
    deleteDraftInvoice: useMutation({
      mutationFn: (id: string) => billingRepo.deleteDraftInvoice(id, requireActor()),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invoices'] }),
    }),
    finaliseInvoice: useMutation({
      mutationFn: (id: string) => billingRepo.finaliseInvoice(id, requireActor()),
      onSuccess: invalidateAll,
    }),
    markInvoiceSent: useMutation({
      mutationFn: (id: string) => billingRepo.markInvoiceSent(id, requireActor()),
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invoices'] }),
    }),
    cancelInvoice: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        billingRepo.cancelInvoice(id, reason, requireActor()),
      onSuccess: invalidateAll,
    }),
    createAdjustmentNote: useMutation({
      mutationFn: (params: {
        parentInvoice: Invoice;
        docType: 'CREDIT_NOTE' | 'DEBIT_NOTE';
        amountPaise: number;
        reason: string;
      }) => billingRepo.createAdjustmentNote({ ...params, actor: requireActor() }),
      onSuccess: invalidateAll,
    }),
    recordPayment: useMutation({
      mutationFn: (p: Omit<Payment, 'id' | 'createdAt' | 'createdBy'>) =>
        billingRepo.recordPayment(p, requireActor()),
      onSuccess: invalidateAll,
    }),
    updateUserRole: useMutation({
      mutationFn: (params: { uid: string; role: UserRole; active: boolean }) =>
        billingRepo.updateUserRole(params.uid, params.role, params.active, requireActor()),
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ['users'] });
        queryClient.invalidateQueries({ queryKey: ['auditLogs'] });
      },
    }),
    seedInitialData: useMutation({
      mutationFn: () => billingRepo.seedInitialData(requireActor()),
      onSuccess: invalidateAll,
    }),
    restoreBackup: useMutation({
      mutationFn: (payload: BillingBackupPayload) =>
        billingRepo.restoreBackup(payload, requireActor()),
      onSuccess: invalidateAll,
    }),
  };
}
