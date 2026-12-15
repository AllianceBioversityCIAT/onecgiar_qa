// @akili-spec assessment/step-1-assessment
import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  Min,
  ValidateBy,
} from 'class-validator';
import { COMMENT_BODY_MAX } from './create-comment.body.js';
import { QUICK_COMMENT_ROLES } from '../quick-comments.service.js';

const trimmed = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * The text of a quick comment: trimmed, 1 to 2,000 characters. One decorator
 * for the save and the edit, so the two cannot drift.
 */
function QuickCommentText(): PropertyDecorator {
  return applyDecorators(
    Transform(trimmed),
    IsString(),
    IsNotEmpty(),
    // The name is `maxLength` so the global pipe words it as TOO_LONG; the
    // count is by character (code point), as the column counts.
    ValidateBy(
      {
        name: 'maxLength',
        validator: {
          validate: (value: unknown) =>
            typeof value === 'string' &&
            Array.from(value).length <= COMMENT_BODY_MAX,
        },
      },
      { context: { max: COMMENT_BODY_MAX } },
    ),
  );
}

/** `GET /quick-comments?role=` (design 6): the role whose list is read. */
export class QuickCommentsQuery {
  @ApiProperty({
    type: String,
    enum: QUICK_COMMENT_ROLES,
    example: 'ASSESSOR',
    description:
      'The role whose quick comments are listed. The caller must hold a live grant of it, or be a QA Admin (admin/acts-as-reviewer)',
  })
  @IsIn(QUICK_COMMENT_ROLES)
  role!: string;
}

/** `POST /quick-comments` (design 6, FR-12): the role and the text, trimmed, 1 to 2,000 characters. */
export class CreateQuickCommentBody {
  @ApiProperty({
    type: String,
    enum: QUICK_COMMENT_ROLES,
    example: 'ASSESSOR',
    description:
      'The role the text is saved for. The caller must hold a live grant of it, or be a QA Admin (admin/acts-as-reviewer)',
  })
  @IsIn(QUICK_COMMENT_ROLES)
  role!: string;

  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: COMMENT_BODY_MAX,
    example: 'Please add the evidence link',
    description:
      'The text, trimmed: 1 to 2,000 characters. The same text (case-sensitive) saved twice for a role is one entry',
  })
  @QuickCommentText()
  body!: string;
}

/** `PATCH /quick-comments/:id` (F-006): the new text, trimmed, 1 to 2,000 characters. */
export class UpdateQuickCommentBody {
  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: COMMENT_BODY_MAX,
    example: 'Please add the evidence link (DOI or URL)',
    description:
      'The new text, trimmed: 1 to 2,000 characters. A text that is already another entry of the role (saved or fixed) is a 409',
  })
  @QuickCommentText()
  body!: string;
}

/** `/quick-comments/:id`: a value that is not an integer is a 400 on its field, never a lookup. A negative id is a fixed text (409 in the service). */
export class QuickCommentParams {
  @ApiProperty({
    type: Number,
    example: 12,
    description:
      '`id` of a saved quick comment of `GET /quick-comments` (`editable: true`). The negative ids of the fixed texts are refused with a 409',
  })
  @Type(() => Number)
  @IsInt()
  @Min(-Number.MAX_SAFE_INTEGER)
  @Max(Number.MAX_SAFE_INTEGER)
  id!: number;
}
