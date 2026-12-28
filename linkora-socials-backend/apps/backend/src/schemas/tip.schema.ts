import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type TipDocument = Tip & Document;

@Schema({ timestamps: true })
export class Tip {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  sender: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  recipient: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Post', required: true })
  post: Types.ObjectId;

  @Prop({ required: true })
  amount: number; // in XLM

  @Prop({ required: true })
  signature: string; // Transaction signature

  @Prop()
  message?: string;

  // Soroban contract invocation tx hash (Linkora Social atomic tip tx).
  // Present only when txMode === 'soroban'; equals `signature` in that case.
  @Prop()
  contractTxHash?: string;

  // How the tip value moved: 'soroban' (atomic contract transfer) or 'horizon-fallback' (classic payment).
  @Prop({ type: String, enum: ['soroban', 'horizon-fallback'], default: 'horizon-fallback' })
  txMode?: string;
}

export const TipSchema = SchemaFactory.createForClass(Tip);

TipSchema.index({ sender: 1, createdAt: -1 });
TipSchema.index({ recipient: 1, createdAt: -1 });
TipSchema.index({ post: 1 });
