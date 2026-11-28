import mongoose, { Document, Model, Schema } from 'mongoose';

export interface ISequenceCounter extends Document {
  key: string;
  sequence: number;
}

const sequenceCounterSchema = new Schema<ISequenceCounter>(
  {
    key: { type: String, required: true, unique: true, index: true },
    sequence: { type: Number, required: true, default: 0 },
  },
  { timestamps: true }
);

export const SequenceCounter: Model<ISequenceCounter> =
  mongoose.models.SequenceCounter || mongoose.model<ISequenceCounter>('SequenceCounter', sequenceCounterSchema);
