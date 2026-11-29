import {
  Flex,
  Box,
  Text,
  HStack,
  IconButton,
  Drawer,
  DrawerBody,
  DrawerOverlay,
  DrawerContent,
  DrawerCloseButton,
  useDisclosure,
  VStack,
  Icon,
  Button,
  useColorModeValue,
} from "@chakra-ui/react";
import { HamburgerIcon } from "@chakra-ui/icons";
import ColorModeSwitch from "./ColorModeSwitch";
import { Link } from "react-router-dom";
import { FaBolt, FaUsers, FaStore, FaNewspaper, FaMapMarkedAlt, FaThLarge, FaIndustry, FaBalanceScale, FaListOl, FaTable, FaRegNewspaper, FaSlidersH, FaCarSide } from "react-icons/fa";
import { useAuth } from "../contexts/AuthContext";
import UserMenu from "./UserMenu";
import AuthModal from "./AuthModal";
import { HomeTab, useHomeTabs } from "../home/nav";
import { HomeView } from "../home/experiment";

// Every other link lives in the Menu drawer (all widths). Compare and Rankings are also in
// the desktop row. The four home views are the tabs (and the first items in the drawer).
const navLinks: { label: string; mobileLabel?: string; to: string; icon: React.ElementType; external?: boolean }[] = [
  { label: "All Cars", mobileLabel: "All electric cars", to: "/cars", icon: FaThLarge },
  { label: "Makes", mobileLabel: "Car makers", to: "/make", icon: FaIndustry },
  { label: "Compare", mobileLabel: "Compare two EVs", to: "/compare", icon: FaBalanceScale },
  { label: "Rankings", mobileLabel: "Rankings by market", to: "/best", icon: FaListOl },
  { label: "People", to: "/people", icon: FaUsers },
  { label: "Marketplace", to: "/marketplace", icon: FaStore },
  // Separate app mounted under the same domain — needs a full page load, not a router Link.
  { label: "Compare Range", to: "/compare-range/", icon: FaMapMarkedAlt, external: true },
  { label: "News", to: "/news", icon: FaNewspaper },
  { label: "About", to: "/about", icon: FaBolt },
];

const desktopLinks = navLinks.filter((l) => l.to === "/compare" || l.to === "/best");

const VIEW_ICONS: Record<HomeView, React.ElementType> = {
  lineup: FaTable,
  magazine: FaRegNewspaper,
  finder: FaSlidersH,
  showroom: FaCarSide,
};

/**
 * The four home views as a segmented control of real links. `aria-current="page"` marks
 * the view on screen (only on `/`). `variant="full"` is the 390 px row: full width,
 * four equal 44 px segments, short labels.
 */
function ViewTabs({
  tabs,
  variant,
  onTabClick,
  prefetch,
}: {
  tabs: HomeTab[];
  variant: "bar" | "full";
  onTabClick: (view: HomeView, e: React.MouseEvent<HTMLAnchorElement>) => void;
  prefetch: (view: HomeView) => void;
}) {
  const trackBg = useColorModeValue("rgba(12, 15, 19, 0.06)", "whiteAlpha.100");
  const activeBg = useColorModeValue("white", "gray.700");
  const activeColor = useColorModeValue("#12863d", "#4ec77f");
  const idleColor = useColorModeValue("#444b55", "gray.300");
  const full = variant === "full";
  return (
    <Box
      as="nav"
      aria-label="Home views"
      display="flex"
      w={full ? "100%" : "auto"}
      bg={trackBg}
      borderRadius="999px"
      p="3px"
      gap="2px"
    >
      {tabs.map((t) => (
        <Box
          as="a"
          key={t.view}
          href={t.href}
          aria-current={t.active ? "page" : undefined}
          onClick={(e: React.MouseEvent<HTMLAnchorElement>) => onTabClick(t.view, e)}
          onMouseEnter={() => prefetch(t.view)}
          onFocus={() => prefetch(t.view)}
          onTouchStart={() => prefetch(t.view)}
          flex={full ? "1 1 0" : "0 0 auto"}
          minW={0}
          display="flex"
          alignItems="center"
          justifyContent="center"
          minH={full ? "44px" : "36px"}
          px={full ? 1 : 4}
          borderRadius="999px"
          fontSize={full ? "14px" : "sm"}
          fontWeight={t.active ? 700 : 500}
          whiteSpace="nowrap"
          color={t.active ? activeColor : idleColor}
          bg={t.active ? activeBg : "transparent"}
          boxShadow={t.active ? "0 1px 2px rgba(12,15,19,0.08), 0 1px 6px rgba(12,15,19,0.06)" : "none"}
          transition="background 0.15s, color 0.15s"
          _hover={{ color: activeColor }}
          _focusVisible={{ outline: "2px solid #12863d", outlineOffset: "2px" }}
        >
          {full ? t.short : t.label}
        </Box>
      ))}
    </Box>
  );
}

const NavBar = () => {
  const home = useHomeTabs();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const { isOpen: isAuthOpen, onOpen: onAuthOpen, onClose: onAuthClose } = useDisclosure();
  const { user, isLoading } = useAuth();

  const navBg = useColorModeValue("rgba(240, 244, 248, 0.85)", "rgba(26, 32, 44, 0.85)");
  const borderColor = useColorModeValue("rgba(34, 197, 94, 0.15)", "rgba(34, 197, 94, 0.3)");
  const textColor = useColorModeValue("gray.700", "gray.200");
  const navLinkColor = useColorModeValue("rgba(26, 34, 48, 0.65)", "gray.400");
  const logoColor = useColorModeValue("#16a34a", "#4ec77f");
  const hoverColor = "#16a34a";
  const drawerBg = useColorModeValue("white", "gray.800");
  const rowHoverBg = useColorModeValue("gray.100", "whiteAlpha.100");
  const rowActiveBg = useColorModeValue("rgba(22, 163, 74, 0.08)", "whiteAlpha.100");
  const groupLabelColor = useColorModeValue("gray.500", "gray.400");
  const switchBg = useColorModeValue("gray.50", "whiteAlpha.50");
  const ghostHover = useColorModeValue("blackAlpha.50", "whiteAlpha.100");
  const showTabs = home.enabled;

  const drawerRow = (icon: React.ElementType, label: string, active = false) => (
    <HStack
      px={4}
      py={2.5}
      borderRadius="12px"
      bg={active ? rowActiveBg : undefined}
      _hover={{ bg: rowHoverBg }}
      transition="background 0.2s"
      spacing={3}
    >
      <Icon as={icon} color={logoColor} boxSize={5} />
      <Text fontWeight={active ? 700 : 500} color={textColor} fontSize="lg">
        {label}
      </Text>
    </HStack>
  );

  return (
    <>
      <Box
        bg={navBg}
        backdropFilter="blur(20px)"
        borderBottom={`1px solid ${borderColor}`}
        position="sticky"
        top={0}
        zIndex={100}
      >
        <Flex
          justifyContent="space-between"
          padding={{ base: "10px 16px", md: "12px 24px" }}
          align="center"
          gap={4}
          maxW="1600px"
          mx="auto"
        >
          <Flex align="center" flex={{ lg: "1 1 0" }} minW={0}>
            <Link to="/">
              <HStack spacing={2}>
                <Icon as={FaBolt} color={logoColor} boxSize={5} />
                <Text
                  fontSize={{ base: "lg", md: "xl" }}
                  fontWeight="700"
                  color={logoColor}
                  letterSpacing="-0.02em"
                  whiteSpace="nowrap"
                >
                  EV Lineup
                </Text>
              </HStack>
            </Link>
          </Flex>

          {/* The four home views, centred (lg and up) */}
          {showTabs && (
            <Box display={{ base: "none", lg: "block" }} flexShrink={0}>
              <ViewTabs tabs={home.tabs} variant="bar" onTabClick={home.onTabClick} prefetch={home.prefetch} />
            </Box>
          )}

          {/* Desktop: Compare, Rankings, Menu, Sign in */}
          <HStack
            display={{ base: "none", lg: "flex" }}
            spacing={{ lg: 4, xl: 6 }}
            flex="1 1 0"
            justify="flex-end"
            minW={0}
          >
            {desktopLinks.map((link) => (
              <Link key={link.label} to={link.to}>
                <Text
                  fontWeight="500"
                  fontSize="sm"
                  color={navLinkColor}
                  whiteSpace="nowrap"
                  _hover={{ color: hoverColor }}
                  transition="color 0.2s"
                >
                  {link.label}
                </Text>
              </Link>
            ))}
            <Button
              size="sm"
              variant="ghost"
              color={textColor}
              leftIcon={<HamburgerIcon />}
              onClick={onOpen}
              fontWeight="500"
              _hover={{ bg: ghostHover }}
            >
              Menu
            </Button>
            {/* Auth: Sign In button or User Menu */}
            {!isLoading &&
              (user ? (
                <UserMenu />
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  colorScheme="green"
                  borderRadius="full"
                  onClick={onAuthOpen}
                  fontWeight="500"
                  flexShrink={0}
                >
                  Sign In
                </Button>
              ))}
          </HStack>

          {/* Below lg: user menu + Menu button */}
          <HStack spacing={2} display={{ base: "flex", lg: "none" }}>
            {!isLoading && user && <UserMenu />}
            <IconButton
              aria-label="Open menu"
              icon={<HamburgerIcon boxSize={5} />}
              variant="ghost"
              color={textColor}
              onClick={onOpen}
              _hover={{ bg: ghostHover }}
            />
          </HStack>
        </Flex>
      </Box>

      {/* Below lg: the four views as a full-width segmented control (not sticky) */}
      {showTabs && (
        <Box display={{ base: "block", lg: "none" }} px={4} pt={2} pb={1} position="relative" zIndex={2}>
          <ViewTabs tabs={home.tabs} variant="full" onTabClick={home.onTabClick} prefetch={home.prefetch} />
        </Box>
      )}

      {/* Menu drawer: the views first, then every other link */}
      <Drawer isOpen={isOpen} placement="right" onClose={onClose}>
        <DrawerOverlay bg="blackAlpha.300" />
        <DrawerContent bg={drawerBg} borderLeft={`1px solid ${borderColor}`}>
          <DrawerCloseButton color={textColor} />
          <DrawerBody pt={14} pb={8}>
            {showTabs && (
              <>
                <Text px={4} mb={1} fontSize="xs" fontWeight="600" letterSpacing="0.08em" textTransform="uppercase" color={groupLabelColor}>
                  Home views
                </Text>
                <VStack as="nav" aria-label="Home views (menu)" spacing={1} align="stretch" mb={4}>
                  {home.tabs.map((t) => (
                    <a
                      key={t.view}
                      href={t.href}
                      aria-current={t.active ? "page" : undefined}
                      onClick={(e) => home.onTabClick(t.view, e, onClose)}
                      onMouseEnter={() => home.prefetch(t.view)}
                      onFocus={() => home.prefetch(t.view)}
                    >
                      {drawerRow(VIEW_ICONS[t.view], t.label, t.active)}
                    </a>
                  ))}
                </VStack>
                <Text px={4} mb={1} fontSize="xs" fontWeight="600" letterSpacing="0.08em" textTransform="uppercase" color={groupLabelColor}>
                  More
                </Text>
              </>
            )}
            <VStack spacing={1} align="stretch">
              {navLinks.map((link) => {
                const row = drawerRow(link.icon, link.mobileLabel || link.label);
                return link.external ? (
                  <a key={link.label} href={link.to}>
                    {row}
                  </a>
                ) : (
                  <Link key={link.label} to={link.to} onClick={onClose}>
                    {row}
                  </Link>
                );
              })}
              {/* Sign In button in the drawer (below lg the header has none) */}
              {!isLoading && !user && (
                <Button
                  colorScheme="green"
                  variant="outline"
                  mx={4}
                  mt={4}
                  display={{ base: "flex", lg: "none" }}
                  onClick={() => {
                    onClose();
                    onAuthOpen();
                  }}
                >
                  Sign In
                </Button>
              )}
            </VStack>

            {/* Dark mode toggle at the end of the drawer */}
            <Box mt={6} px={2}>
              <Box p={4} borderRadius="12px" bg={switchBg}>
                <ColorModeSwitch />
              </Box>
            </Box>
          </DrawerBody>
        </DrawerContent>
      </Drawer>

      {/* Auth Modal */}
      <AuthModal isOpen={isAuthOpen} onClose={onAuthClose} />
    </>
  );
};

export default NavBar;
