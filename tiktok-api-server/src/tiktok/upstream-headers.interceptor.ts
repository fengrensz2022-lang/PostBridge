import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';

import { Observable, map } from 'rxjs';
import type { TiktokResponse } from './tiktok.client';

@Injectable()
export class UpstreamHeadersInterceptor implements NestInterceptor<TiktokResponse, unknown> {
  intercept(context: ExecutionContext, next: CallHandler<TiktokResponse>): Observable<unknown> {


    return next.handle().pipe(
      map((upstream) => {
        const page = upstream.data as Record<string,any>;
        // Keep identifiers, measured metadata and cursor fields. Omit media download links and private state.
        function compact(item:any) {
          if(!item || typeof item!=='object')return undefined;
          const {id,desc,createTime,imagePost,isAd}=item;
          return {id,desc,createTime,isAd,imagePost:!!imagePost,
            author:{uniqueId:item.author?.uniqueId,nickname:item.author?.nickname,avatarThumb:item.author?.avatarThumb},
            stats:{playCount:item.stats?.playCount ?? item.statsV2?.playCount},
            video:{originCover:item.video?.originCover || item.video?.cover || item.video?.dynamicCover}};
        }
        return {
          cursor:page?.cursor,has_more:page?.has_more,hasMore:page?.hasMore,
          log_pb:{impr_id:page?.log_pb?.impr_id},
          status_code:page?.status_code,statusCode:page?.statusCode,
          data:Array.isArray(page?.data)?page.data.map((entry:any)=>({item:compact(entry?.item || entry)})):undefined,
          itemList:Array.isArray(page?.itemList)?page.itemList.map(compact):undefined,
        };
      }),
    );
  }
}
