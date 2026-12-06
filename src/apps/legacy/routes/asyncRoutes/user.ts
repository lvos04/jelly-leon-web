import { AsyncRoute } from '../../../../components/router/AsyncRoute';
import { jlUserRoutes } from 'jelly-leon/hooks/routes';

export const ASYNC_USER_ROUTES: AsyncRoute[] = [
    { path: 'mypreferencesmenu', page: 'user/settings' },
    { path: 'quickconnect', page: 'quickConnect' },
    { path: 'search', page: 'search' },
    { path: 'userprofile', page: 'user/userprofile' },
    ...jlUserRoutes()
];
