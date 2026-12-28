import { Modal, View, TouchableOpacity, Linking } from 'react-native';
import { Text } from '@/components/ui/text';
import { explorerTxUrl } from '@/lib/stellar';
import { buildTipProof, type TipTxMode } from '@/services/stellar-social';

interface TipSuccessModalProps {
  visible: boolean;
  onClose: () => void;
  amount: number;
  username: string;
  txHash?: string;
  contractId?: string;
  contractTxHash?: string;
  txMode?: TipTxMode;
}

export function TipSuccessModal({
  visible,
  onClose,
  amount,
  username,
  txHash,
  contractId,
  contractTxHash,
  txMode,
}: TipSuccessModalProps) {
  const proof = buildTipProof({
    postId: '',
    amount,
    txHash,
    contractTxHash,
    txMode,
  });
  const isSoroban = proof.mode === 'soroban' && Boolean(contractTxHash);
  const activeTxHash = isSoroban ? contractTxHash : txHash;
  const activeTxUrl = activeTxHash ? explorerTxUrl(activeTxHash) : null;
  // Show a separate Horizon payment box ONLY if it exists and differs from the Soroban tx.
  const showSeparatePayment =
    !isSoroban && Boolean(txHash) && txHash !== contractTxHash;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 items-center justify-center bg-black/50 p-4">
        <View className="w-full max-w-sm rounded-3xl bg-card p-6">
          <View className="mb-4 h-1.5 w-12 self-center rounded-full bg-border" />
          <Text className="text-xl font-bold">Tip sent on Stellar ✨</Text>
          <Text className="mt-2 text-sm text-muted-foreground">
            You tipped {amount} XLM to @{username}.
            {isSoroban
              ? ' Settled atomically by the Linkora Social Soroban contract — XLM moved inside the contract call.'
              : ' Sent as a classic Stellar payment (Soroban fallback).'}
          </Text>

          <View className="mt-4 rounded-2xl border border-border bg-background p-3">
            <Text className="text-xs font-medium text-muted-foreground">Soroban tipping contract</Text>
            <Text selectable className="mt-1 text-xs text-foreground" numberOfLines={2}>
              {contractId || '—'}
            </Text>
          </View>

          {isSoroban && contractTxHash ? (
            <View className="mt-3 rounded-2xl border border-border bg-background p-3">
              <Text className="text-xs font-medium text-muted-foreground">
                Atomic Soroban tip tx (transfer + receipt)
              </Text>
              <Text selectable className="mt-1 text-xs text-foreground" numberOfLines={2}>
                {contractTxHash}
              </Text>
            </View>
          ) : (
            <Text className="mt-3 text-xs text-muted-foreground">
              Horizon fallback: XLM moved via a classic payment, so no Soroban tip receipt was recorded for this tip.
            </Text>
          )}

          {showSeparatePayment && txHash ? (
            <View className="mt-3 rounded-2xl border border-border bg-background p-3">
              <Text className="text-xs font-medium text-muted-foreground">Payment transaction hash</Text>
              <Text selectable className="mt-1 text-xs text-foreground" numberOfLines={2}>
                {txHash}
              </Text>
            </View>
          ) : null}

          <View className="mt-5 gap-3">
            {activeTxUrl && (
              <TouchableOpacity
                onPress={() => Linking.openURL(activeTxUrl)}
                className="rounded-xl bg-primary py-3 active:opacity-90"
              >
                <Text className="text-center font-semibold text-primary-foreground">
                  {isSoroban ? 'View atomic tip tx on Stellar Expert' : 'View payment tx on Stellar Expert'}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => Linking.openURL(proof.explorerContractUrl)}
              className="rounded-xl border border-border py-3 active:opacity-70"
            >
              <Text className="text-center font-semibold">View Soroban contract</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => Linking.openURL(proof.registryContractUrl)}
              className="rounded-xl border border-border py-3 active:opacity-70"
            >
              <Text className="text-center font-semibold">View on Stellar Registry</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose} className="py-2 active:opacity-70">
              <Text className="text-center text-sm text-muted-foreground">Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
