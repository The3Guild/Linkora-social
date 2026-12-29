import {
  ActivityIndicator,
  Modal,
  Pressable,
  TextInput,
  View,
} from 'react-native';
import { Text } from '@/components/ui/text';
import { useState } from 'react';
import { toast } from 'sonner-native';
import { useTranslation } from 'react-i18next';
import { Zap, Shield, Info } from 'lucide-react-native';
import { Icon } from '@/components/ui/icon';

interface TipModalProps {
  visible: boolean;
  onClose: () => void;
  onSubmit: (amount: number, message?: string) => void | Promise<void>;
  recipientUsername: string;
  recipientAddress?: string;
  isSubmitting: boolean;
}

const QUICK_AMOUNTS = [1, 5, 10, 25];

export function TipModal({
  visible,
  onClose,
  onSubmit,
  recipientUsername,
  recipientAddress,
  isSubmitting,
}: TipModalProps) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [showInfo, setShowInfo] = useState(false);

  const handleClose = () => {
    if (isSubmitting) return;
    setAmount('');
    setMessage('');
    setShowInfo(false);
    onClose();
  };

  const handleSubmit = () => {
    const tipAmount = parseFloat(amount);
    if (!amount || isNaN(tipAmount) || tipAmount <= 0) {
      toast.error(t('errors.invalidAmount'));
      return;
    }
    if (tipAmount < 0.5) {
      toast.error('Minimum tip is 0.5 XLM');
      return;
    }
    onSubmit(tipAmount, message.trim() || undefined);
  };

  const selectQuick = (val: number) => {
    setAmount(String(val));
  };

  const parsedAmount = parseFloat(amount);
  const fee = !isNaN(parsedAmount) && parsedAmount > 0
    ? (parsedAmount * 0.005).toFixed(4)
    : '—';
  const net = !isNaN(parsedAmount) && parsedAmount > 0
    ? (parsedAmount * 0.995).toFixed(4)
    : '—';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleClose}
    >
      <Pressable
        className="flex-1 justify-end bg-black/60"
        onPress={handleClose}
        accessibilityLabel="Close tip modal"
      >
        <Pressable onPress={() => {}} className="w-full">
          <View className="w-full rounded-t-3xl bg-card px-5 pb-10 pt-4">
            {/* Handle bar */}
            <View className="mb-5 h-1 w-10 self-center rounded-full bg-border" />

            {/* Header */}
            <View className="mb-5 flex-row items-center justify-between">
              <View>
                <Text className="text-2xl font-bold text-foreground">
                  Send Tip
                </Text>
                <Text className="mt-0.5 text-sm text-muted-foreground">
                  to{' '}
                  <Text className="font-semibold text-foreground">
                    @{recipientUsername}
                  </Text>
                </Text>
              </View>
              {/* x402 / Soroban badge */}
              <View className="flex-row items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 dark:border-blue-900 dark:bg-blue-950">
                <Icon as={Zap} size={12} className="text-blue-600 dark:text-blue-400" />
                <Text className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  Soroban
                </Text>
              </View>
            </View>

            {/* Quick amounts */}
            <View className="mb-4 flex-row gap-2">
              {QUICK_AMOUNTS.map((q) => (
                <Pressable
                  key={q}
                  onPress={() => selectQuick(q)}
                  className={`flex-1 rounded-xl border py-2.5 active:opacity-70 ${
                    amount === String(q)
                      ? 'border-primary bg-primary'
                      : 'border-border bg-background'
                  }`}
                >
                  <Text
                    className={`text-center text-sm font-semibold ${
                      amount === String(q)
                        ? 'text-primary-foreground'
                        : 'text-foreground'
                    }`}
                  >
                    {q} XLM
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Amount input */}
            <View className="mb-3">
              <Text className="mb-1.5 text-sm font-medium text-muted-foreground">
                Custom amount (XLM)
              </Text>
              <View className="flex-row items-center rounded-xl border border-border bg-background px-4">
                <Text className="mr-2 text-lg font-semibold text-muted-foreground">
                  ✦
                </Text>
                <TextInput
                  value={amount}
                  onChangeText={setAmount}
                  placeholder="0.00"
                  keyboardType="decimal-pad"
                  placeholderTextColor="#8C8C98"
                  returnKeyType="done"
                  className="flex-1 py-3.5 text-lg font-semibold text-foreground"
                />
                <Text className="ml-2 text-sm font-medium text-muted-foreground">
                  XLM
                </Text>
              </View>
            </View>

            {/* Message input */}
            <View className="mb-4">
              <Text className="mb-1.5 text-sm font-medium text-muted-foreground">
                Message{' '}
                <Text className="text-xs text-muted-foreground/60">
                  (optional)
                </Text>
              </Text>
              <TextInput
                value={message}
                onChangeText={(t) => setMessage(t.slice(0, 280))}
                placeholder="Great work! 🚀"
                placeholderTextColor="#8C8C98"
                maxLength={280}
                multiline
                numberOfLines={2}
                returnKeyType="done"
                blurOnSubmit
                className="rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground"
              />
              {message.length > 0 && (
                <Text className="mt-1 text-right text-xs text-muted-foreground">
                  {message.length}/280
                </Text>
              )}
            </View>

            {/* Fee breakdown */}
            {!isNaN(parsedAmount) && parsedAmount > 0 && (
              <View className="mb-4 rounded-xl border border-border bg-background p-3">
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs text-muted-foreground">
                    Creator receives (net)
                  </Text>
                  <Text className="text-xs font-semibold text-foreground">
                    {net} XLM
                  </Text>
                </View>
                <View className="mt-1.5 flex-row items-center justify-between">
                  <Text className="text-xs text-muted-foreground">
                    Protocol fee (0.5%)
                  </Text>
                  <Text className="text-xs text-muted-foreground">
                    {fee} XLM
                  </Text>
                </View>
              </View>
            )}

            {/* Atomic payment info row */}
            <Pressable
              onPress={() => setShowInfo((v) => !v)}
              className="mb-5 flex-row items-center gap-2"
              accessibilityRole="button"
            >
              <Icon
                as={Shield}
                size={14}
                className="text-emerald-500"
              />
              <Text className="flex-1 text-xs text-emerald-600 dark:text-emerald-400">
                Atomic on-chain payment · settled by Soroban contract
              </Text>
              <Icon
                as={Info}
                size={13}
                className="text-muted-foreground"
              />
            </Pressable>

            {showInfo && (
              <View className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
                <Text className="text-xs leading-5 text-emerald-800 dark:text-emerald-300">
                  Your XLM moves directly inside a single Soroban invocation —
                  no separate payment step, no backend promise. The Linkora
                  Social contract transfers the net amount to the creator and
                  the 0.5% fee to the protocol treasury atomically, then writes
                  an immutable on-chain tip receipt. If anything fails, nothing
                  moves.
                </Text>
              </View>
            )}

            {/* Action buttons */}
            <View className="gap-3">
              <Pressable
                onPress={handleSubmit}
                disabled={isSubmitting || !amount}
                className={`w-full flex-row items-center justify-center gap-2 rounded-2xl py-4 active:opacity-90 ${
                  isSubmitting || !amount
                    ? 'bg-primary/50'
                    : 'bg-primary'
                }`}
              >
                {isSubmitting ? (
                  <>
                    <ActivityIndicator size="small" color="#fff" />
                    <Text className="text-base font-bold text-primary-foreground">
                      Sending…
                    </Text>
                  </>
                ) : (
                  <>
                    <Icon as={Zap} size={18} className="text-primary-foreground" />
                    <Text className="text-base font-bold text-primary-foreground">
                      Send{amount && !isNaN(parseFloat(amount)) ? ` ${parseFloat(amount)} XLM` : ' Tip'}
                    </Text>
                  </>
                )}
              </Pressable>

              <Pressable
                onPress={handleClose}
                disabled={isSubmitting}
                className="w-full py-3 active:opacity-70"
              >
                <Text className="text-center text-sm text-muted-foreground">
                  Cancel
                </Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
