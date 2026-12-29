import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { Text } from '@/components/ui/text';
import { Icon } from '@/components/ui/icon';
import {
  CheckCircle,
  Copy,
  ExternalLink,
  Shield,
  Zap,
  AlertTriangle,
} from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { toast } from 'sonner-native';
import { buildTipProof, type TipTxMode } from '@/services/stellar-social';
import { LINKORA_SOCIAL_CONTRACT_ID } from '@/lib/stellar';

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

function HashRow({
  label,
  value,
  url,
}: {
  label: string;
  value: string;
  url?: string;
}) {
  const copy = async () => {
    await Clipboard.setStringAsync(value);
    toast.success('Copied');
  };

  return (
    <View className="mb-2 rounded-xl border border-border bg-background p-3">
      <Text className="mb-1 text-xs font-medium text-muted-foreground">
        {label}
      </Text>
      <Text selectable numberOfLines={1} className="text-xs text-foreground">
        {value.slice(0, 24)}…{value.slice(-8)}
      </Text>
      <View className="mt-2 flex-row gap-2">
        <Pressable
          onPress={copy}
          className="flex-row items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 active:opacity-70"
        >
          <Icon as={Copy} size={12} className="text-muted-foreground" />
          <Text className="text-xs text-muted-foreground">Copy</Text>
        </Pressable>
        {url && (
          <Pressable
            onPress={() => Linking.openURL(url)}
            className="flex-row items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 active:opacity-70"
          >
            <Icon as={ExternalLink} size={12} className="text-muted-foreground" />
            <Text className="text-xs text-muted-foreground">Stellar Expert</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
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
  const netXlm   = (amount * 0.995).toFixed(4);
  const feeXlm   = (amount * 0.005).toFixed(4);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable className="flex-1 justify-end bg-black/60" onPress={onClose}>
        <Pressable onPress={() => {}}>
          <View className="w-full rounded-t-3xl bg-card px-5 pb-10 pt-4">
            {/* Handle */}
            <View className="mb-5 h-1 w-10 self-center rounded-full bg-border" />

            {/* Success icon */}
            <View className="mb-5 items-center">
              <View className="mb-3 h-16 w-16 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950">
                <Icon as={CheckCircle} size={36} className="text-emerald-500" />
              </View>
              <Text className="text-2xl font-bold text-foreground">Tip Sent!</Text>
              <Text className="mt-1 text-sm text-muted-foreground">
                <Text className="font-semibold text-foreground">{amount} XLM</Text>
                {' '}to @{username}
              </Text>
            </View>

            {/* Settlement badge */}
            {isSoroban ? (
              <View className="mb-4 flex-row items-center justify-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 py-2 dark:border-emerald-900 dark:bg-emerald-950/50">
                <Icon as={Shield} size={14} className="text-emerald-600 dark:text-emerald-400" />
                <Text className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  Atomic Soroban settlement · immutable on-chain receipt
                </Text>
              </View>
            ) : (
              <View className="mb-4 flex-row items-center justify-center gap-2 rounded-full border border-amber-200 bg-amber-50 py-2 dark:border-amber-900 dark:bg-amber-950/50">
                <Icon as={AlertTriangle} size={14} className="text-amber-600 dark:text-amber-400" />
                <Text className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                  Classic Horizon payment · no Soroban receipt
                </Text>
              </View>
            )}

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 300 }}>
              {/* Amount breakdown */}
              <View className="mb-3 rounded-xl border border-border bg-background p-3">
                <Text className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Transaction Summary
                </Text>
                <View className="flex-row items-center justify-between py-0.5">
                  <Text className="text-sm text-muted-foreground">Sent</Text>
                  <Text className="text-sm font-semibold text-foreground">{amount} XLM</Text>
                </View>
                {isSoroban && (
                  <>
                    <View className="flex-row items-center justify-between py-0.5">
                      <Text className="text-sm text-muted-foreground">Creator receives</Text>
                      <Text className="text-sm font-semibold text-emerald-600">{netXlm} XLM</Text>
                    </View>
                    <View className="flex-row items-center justify-between py-0.5">
                      <Text className="text-sm text-muted-foreground">Protocol fee (0.5%)</Text>
                      <Text className="text-sm text-muted-foreground">{feeXlm} XLM</Text>
                    </View>
                  </>
                )}
              </View>

              {/* Transaction hash */}
              {isSoroban && contractTxHash && (
                <HashRow
                  label="Soroban tip transaction"
                  value={contractTxHash}
                  url={proof.explorerContractTxUrl}
                />
              )}
              {!isSoroban && txHash && (
                <HashRow
                  label="Horizon payment transaction"
                  value={txHash}
                  url={proof.explorerPaymentUrl}
                />
              )}

              {/* Contract ID */}
              <View className="mb-2 rounded-xl border border-border bg-background p-3">
                <Text className="mb-1 text-xs font-medium text-muted-foreground">
                  Linkora Social contract
                </Text>
                <Text selectable numberOfLines={1} className="text-xs text-foreground">
                  {(contractId || LINKORA_SOCIAL_CONTRACT_ID).slice(0, 20)}…
                </Text>
              </View>
            </ScrollView>

            {/* CTA buttons */}
            <View className="mt-4 gap-2.5">
              {(isSoroban ? proof.explorerContractTxUrl : proof.explorerPaymentUrl) && (
                <Pressable
                  onPress={() =>
                    Linking.openURL(
                      isSoroban ? proof.explorerContractTxUrl! : proof.explorerPaymentUrl!
                    )
                  }
                  className="w-full flex-row items-center justify-center gap-2 rounded-2xl bg-primary py-3.5 active:opacity-90"
                >
                  <Icon as={ExternalLink} size={16} className="text-primary-foreground" />
                  <Text className="text-sm font-bold text-primary-foreground">
                    View on Stellar Expert
                  </Text>
                </Pressable>
              )}

              <View className="flex-row gap-2">
                <Pressable
                  onPress={() => Linking.openURL(proof.registryContractUrl)}
                  className="flex-1 flex-row items-center justify-center gap-1.5 rounded-2xl border border-border py-3 active:opacity-70"
                >
                  <Icon as={Zap} size={13} className="text-muted-foreground" />
                  <Text className="text-xs font-semibold text-foreground">Registry</Text>
                </Pressable>
                <Pressable
                  onPress={() => Linking.openURL(proof.explorerContractUrl)}
                  className="flex-1 flex-row items-center justify-center gap-1.5 rounded-2xl border border-border py-3 active:opacity-70"
                >
                  <Icon as={Shield} size={13} className="text-muted-foreground" />
                  <Text className="text-xs font-semibold text-foreground">Contract</Text>
                </Pressable>
              </View>

              <Pressable onPress={onClose} className="w-full py-2 active:opacity-70">
                <Text className="text-center text-sm text-muted-foreground">Close</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
